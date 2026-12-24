/**
 * Camada LGPD por workspace (governança owner/admin).
 * GET  ?organizationId=  inventário, configurações (DPO), solicitações,
 *                        consentimentos e incidentes do workspace
 * POST { organizationId, action, ... }
 *      settings | request | consent | incident | request_status
 * Nada aqui apaga dado real: eliminação é decisão governada registrada,
 * com fundamento quando há obrigação legal. Sem a migration
 * 20270109000000, responde indisponível.
 */
import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { recordAuditEvent } from "@/lib/api/audit";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  LGPD_INVENTORY, LGPD_RIGHTS, LGPD_CONSENT_PURPOSES, lgpdSummary,
  lgpdRequestDueAt, incidentNotificationDueAt, canTransitionLgpdRequest,
  type LgpdRequestStatus,
} from "@/lib/lgpd";
import { LGPD_PROTOCOL_RULES, lgpdGaps, lgpdProtocolSummary } from "@/lib/lgpd-protocol";

export const dynamic = "force-dynamic";

function unavailable(detail: string) {
  return NextResponse.json(
    { error: "lgpd_unavailable", detail: `Camada LGPD indisponível — migration pendente. ${detail}` },
    { status: 503, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin"]);
  if (!guard.ok) return guard.response;
  const admin = createAdminClient();
  const [settings, requests, consents, incidents] = await Promise.all([
    admin.from("organization_privacy_settings").select("*").eq("organization_id", organizationId).maybeSingle(),
    admin.from("lgpd_data_subject_requests").select("*").eq("organization_id", organizationId).order("received_at", { ascending: false }).limit(100),
    admin.from("lgpd_consents").select("*").eq("organization_id", organizationId).order("granted_at", { ascending: false }).limit(100),
    admin.from("lgpd_incidents").select("*").eq("organization_id", organizationId).order("detected_at", { ascending: false }).limit(50),
  ]);
  const error = settings.error ?? requests.error ?? consents.error ?? incidents.error;
  if (error) return unavailable(error.message.slice(0, 160));
  await recordAuditEvent({
    organizationId, actorId: guard.ctx.userId, actorEmail: guard.ctx.userEmail,
    eventType: "lgpd.viewed", entityType: "organization", entityId: organizationId,
    metadata: { scope: "workspace" },
  });
  return NextResponse.json(
    { ok: true, summary: lgpdSummary(), protocol: lgpdProtocolSummary(),
      rules: LGPD_PROTOCOL_RULES,
      gaps: lgpdGaps({
        dpoConfigured: Boolean(settings.data?.dpo_email),
        overdueRequests: (requests.data ?? []).filter((r) => !["atendida","recusada_fundamentada","cancelada"].includes(r.status) && Date.parse(r.due_at) < Date.now()).length,
        openIncidents: (incidents.data ?? []).filter((i) => i.status !== "encerrado").length,
      }),
      inventory: LGPD_INVENTORY,
      settings: settings.data, requests: requests.data ?? [],
      consents: consents.data ?? [], incidents: incidents.data ?? [] },
    { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const organizationId = String(body?.organizationId ?? "");
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin"]);
  if (!guard.ok) return guard.response;
  const admin = createAdminClient();
  const action = String(body?.action ?? "");
  const audit = (eventType: string, metadata: Record<string, unknown>) =>
    recordAuditEvent({ organizationId, actorId: guard.ctx.userId, actorEmail: guard.ctx.userEmail,
      eventType, entityType: "organization", entityId: organizationId, metadata });

  if (action === "settings") {
    const dpoEmail = body?.dpoEmail ? String(body.dpoEmail).trim() : null;
    if (dpoEmail && !dpoEmail.includes("@")) {
      return NextResponse.json({ error: "invalid_dpo_email" }, { status: 400 });
    }
    const { error } = await admin.from("organization_privacy_settings").upsert({
      organization_id: organizationId,
      controller_name: body?.controllerName ? String(body.controllerName).slice(0, 200) : null,
      dpo_name: body?.dpoName ? String(body.dpoName).slice(0, 200) : null,
      dpo_email: dpoEmail,
      updated_by: guard.ctx.userId, updated_at: new Date().toISOString(),
    });
    if (error) return unavailable(error.message.slice(0, 160));
    await audit("lgpd.settings_updated", { dpoConfigured: Boolean(dpoEmail) });
    return NextResponse.json({ ok: true });
  }

  if (action === "request") {
    const rightType = String(body?.rightType ?? "");
    const subjectRef = String(body?.subjectRef ?? "").trim().slice(0, 200);
    if (!(LGPD_RIGHTS as readonly string[]).includes(rightType) || !subjectRef) {
      return NextResponse.json({ error: "invalid_request" }, { status: 400 });
    }
    const now = new Date();
    const { data, error } = await admin.from("lgpd_data_subject_requests").insert({
      organization_id: organizationId, right_type: rightType, subject_ref: subjectRef,
      received_at: now.toISOString(), due_at: lgpdRequestDueAt(now).toISOString(),
      created_by: guard.ctx.userId,
    }).select("id, due_at").single();
    if (error) return unavailable(error.message.slice(0, 160));
    await audit("lgpd.request_received", { rightType, requestId: data.id });
    return NextResponse.json({ ok: true, request: data });
  }

  if (action === "request_status") {
    const id = String(body?.id ?? "");
    const to = String(body?.status ?? "") as LgpdRequestStatus;
    const { data: current, error: readError } = await admin
      .from("lgpd_data_subject_requests").select("status")
      .eq("id", id).eq("organization_id", organizationId).maybeSingle();
    if (readError) return unavailable(readError.message.slice(0, 160));
    if (!current) return NextResponse.json({ error: "not_found" }, { status: 404 });
    if (!canTransitionLgpdRequest(current.status as LgpdRequestStatus, to)) {
      return NextResponse.json({ error: "invalid_transition" }, { status: 409 });
    }
    const decided = to === "atendida" || to === "recusada_fundamentada";
    const { error } = await admin.from("lgpd_data_subject_requests").update({
      status: to,
      decided_at: decided ? new Date().toISOString() : null,
      decided_by: decided ? guard.ctx.userId : null,
      decision_note: body?.note ? String(body.note).slice(0, 1000) : null,
    }).eq("id", id).eq("organization_id", organizationId);
    if (error) return unavailable(error.message.slice(0, 160));
    await audit("lgpd.request_status", { requestId: id, status: to });
    return NextResponse.json({ ok: true });
  }

  if (action === "consent") {
    const purpose = String(body?.purpose ?? "");
    const subjectRef = String(body?.subjectRef ?? "").trim().slice(0, 200);
    if (!(LGPD_CONSENT_PURPOSES as readonly string[]).includes(purpose) || !subjectRef) {
      return NextResponse.json({ error: "invalid_consent" }, { status: 400 });
    }
    const granted = body?.granted !== false;
    const { error } = await admin.from("lgpd_consents").insert({
      organization_id: organizationId, subject_ref: subjectRef, purpose, granted,
      revoked_at: granted ? null : new Date().toISOString(),
      created_by: guard.ctx.userId,
    });
    if (error) return unavailable(error.message.slice(0, 160));
    await audit(granted ? "lgpd.consent_granted" : "lgpd.consent_revoked", { purpose });
    return NextResponse.json({ ok: true });
  }

  if (action === "incident") {
    const title = String(body?.title ?? "").trim().slice(0, 240);
    if (!title) return NextResponse.json({ error: "invalid_incident" }, { status: 400 });
    const now = new Date();
    const { data, error } = await admin.from("lgpd_incidents").insert({
      organization_id: organizationId, title,
      description: body?.description ? String(body.description).slice(0, 2000) : null,
      detected_at: now.toISOString(),
      notification_due_at: incidentNotificationDueAt(now).toISOString(),
      created_by: guard.ctx.userId,
    }).select("id, notification_due_at").single();
    if (error) return unavailable(error.message.slice(0, 160));
    await audit("lgpd.incident_registered", { incidentId: data.id });
    return NextResponse.json({ ok: true, incident: data });
  }

  return NextResponse.json({ error: "unknown_action" }, { status: 400 });
}
