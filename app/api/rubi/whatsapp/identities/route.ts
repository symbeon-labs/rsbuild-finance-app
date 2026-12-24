import { randomInt } from "node:crypto";
import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { recordAuditEvent } from "@/lib/api/audit";
import { createClient } from "@/lib/supabase/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { isRsbuildPlatformAdmin } from "@/lib/api/platform-admin";
import { hashOptinCode, normalizePhoneE164, type WhatsAppScope } from "@/lib/rubi-whatsapp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store" };
const SCOPES: WhatsAppScope[] = ["estado_dia", "titulo", "documento", "propostas", "entrada_documento", "auditoria_diaria"];
const ROLES = ["owner", "admin", "operator", "viewer"];

function sanitizeScopes(value: unknown): WhatsAppScope[] {
  if (!Array.isArray(value)) return ["estado_dia", "titulo", "documento"];
  const scopes = value.filter((s): s is WhatsAppScope => SCOPES.includes(s as WhatsAppScope));
  return scopes.length ? [...new Set(scopes)] : ["estado_dia"];
}


/**
 * WhatsApp em desenvolvimento: cadastro e configuração só no bastidor
 * RSBUILD. Cliente vê o cadeado na Central e não acessa esta rota.
 * (?scope=platform) vê agregados — sem conversa crua.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  if (url.searchParams.get("scope") === "platform") {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user || !(await (async()=>{const a=getAdminClient();return a?isRsbuildPlatformAdmin(a,user.id):false;})())) {
      return NextResponse.json({ error: "forbidden" }, { status: 403, headers: noStore });
    }
    const admin = getAdminClient();
    if (!admin) return NextResponse.json({ error: "unavailable" }, { status: 503, headers: noStore });
    const { data } = await admin.from("rubi_whatsapp_identities")
      .select("organization_id, status").limit(1000);
    const aggregates = new Map<string, Record<string, number>>();
    for (const row of data ?? []) {
      const bucket = aggregates.get(row.organization_id) ?? {};
      bucket[row.status] = (bucket[row.status] ?? 0) + 1;
      aggregates.set(row.organization_id, bucket);
    }
    return NextResponse.json(
      { aggregates: [...aggregates].map(([organizationId, counts]) => ({ organizationId, counts })) },
      { status: 200, headers: noStore }
    );
  }

  const organizationId = url.searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin"]);
  if (!guard.ok) return guard.response;
  const admin = getAdminClient();
  if (!admin) return NextResponse.json({ error: "unavailable" }, { status: 503, headers: noStore });
  if (!(await isRsbuildPlatformAdmin(admin, guard.ctx.userId))) {
    return NextResponse.json({ error: "whatsapp_in_development", locked: true }, { status: 403, headers: noStore });
  }
  const [{ data: identities }, { data: auditConfig }] = await Promise.all([
    admin.from("rubi_whatsapp_identities")
      .select("id, display_name, phone_e164, role, scopes, status, opt_in_at, created_at")
      .eq("organization_id", organizationId).order("created_at", { ascending: false }).limit(100),
    admin.from("rubi_whatsapp_daily_audit_config")
      .select("enabled, local_time, timezone").eq("organization_id", organizationId).maybeSingle()
  ]);
  return NextResponse.json(
    { identities: identities ?? [], dailyAudit: auditConfig ?? { enabled: false, local_time: "09:30", timezone: "America/Bahia" } },
    { status: 200, headers: noStore }
  );
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const organizationId = String(body?.organizationId ?? "");
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin"]);
  if (!guard.ok) return guard.response;
  const displayName = String(body?.displayName ?? "").trim().slice(0, 80);
  const phone = normalizePhoneE164(String(body?.phone ?? ""));
  const role = ROLES.includes(String(body?.role)) ? String(body?.role) : "operator";
  if (displayName.length < 2 || !phone) {
    return NextResponse.json({ error: "invalid_identity" }, { status: 400, headers: noStore });
  }
  const admin = getAdminClient();
  if (!admin) return NextResponse.json({ error: "unavailable" }, { status: 503, headers: noStore });
  if (!(await isRsbuildPlatformAdmin(admin, guard.ctx.userId))) {
    return NextResponse.json({ error: "whatsapp_in_development", locked: true }, { status: 403, headers: noStore });
  }
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const { data, error } = await admin.from("rubi_whatsapp_identities").insert({
    organization_id: organizationId,
    display_name: displayName,
    phone_e164: phone,
    role,
    scopes: sanitizeScopes(body?.scopes),
    status: "pending_optin",
    optin_code_hash: hashOptinCode(code),
    optin_expires_at: new Date(Date.now() + 72 * 60 * 60 * 1000).toISOString(),
    created_by: guard.ctx.userId
  }).select("id, display_name, phone_e164, role, scopes, status").single();
  if (error) {
    const reason = error.message?.includes("whatsapp_qa_only") ? "whatsapp_qa_only"
      : error.code === "23505" ? "phone_already_registered" : "create_failed";
    return NextResponse.json({ error: reason }, { status: reason === "create_failed" ? 502 : 409, headers: noStore });
  }
  await recordAuditEvent({
    organizationId, actorId: guard.ctx.userId, actorEmail: guard.ctx.userEmail,
    eventType: "rubi.whatsapp.identity_created", entityType: "rubi_whatsapp",
    entityId: data.id, metadata: { role, scopes: data.scopes, executes: false }
  });
  // Código exibido uma vez ao responsável, para entregar à pessoa.
  return NextResponse.json({ identity: data, optinCode: code }, { status: 201, headers: noStore });
}

export async function PATCH(request: Request) {
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const action = String(body?.action ?? "");
  const admin = getAdminClient();
  if (!admin) return NextResponse.json({ error: "unavailable" }, { status: 503, headers: noStore });

  if (action === "daily_audit_config") {
    const organizationId = String(body?.organizationId ?? "");
    const guard = await requireOrgContext(request, organizationId, ["owner", "admin"]);
    if (!guard.ok) return guard.response;
    if (!(await isRsbuildPlatformAdmin(admin, guard.ctx.userId))) {
      return NextResponse.json({ error: "whatsapp_in_development", locked: true }, { status: 403, headers: noStore });
    }
    const localTime = /^\d{2}:\d{2}$/.test(String(body?.localTime)) ? String(body?.localTime) : "09:30";
    const { error } = await admin.from("rubi_whatsapp_daily_audit_config").upsert({
      organization_id: organizationId,
      enabled: body?.enabled !== false,
      local_time: localTime,
      timezone: String(body?.timezone ?? "America/Bahia").slice(0, 60),
      updated_by: guard.ctx.userId,
      updated_at: new Date().toISOString()
    });
    if (error) {
      const reason = error.message?.includes("whatsapp_qa_only") ? "whatsapp_qa_only" : "config_failed";
      return NextResponse.json({ error: reason }, { status: reason === "config_failed" ? 502 : 409, headers: noStore });
    }
    await recordAuditEvent({
      organizationId, actorId: guard.ctx.userId, actorEmail: guard.ctx.userEmail,
      eventType: "rubi.whatsapp.daily_audit_configured", entityType: "rubi_whatsapp",
      metadata: { enabled: body?.enabled !== false, localTime, executes: false }
    });
    return NextResponse.json({ ok: true }, { status: 200, headers: noStore });
  }

  const identityId = String(body?.identityId ?? "");
  if (!identityId || !["revoke", "suspend", "update_scopes"].includes(action)) {
    return NextResponse.json({ error: "invalid_action" }, { status: 400, headers: noStore });
  }
  const { data: identity } = await admin.from("rubi_whatsapp_identities")
    .select("id, organization_id, status").eq("id", identityId).maybeSingle();
  if (!identity) return NextResponse.json({ error: "not_found" }, { status: 404, headers: noStore });

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const platformAdmin = user ? await isRsbuildPlatformAdmin(admin, user.id) : false;
  if (!platformAdmin) {
    return NextResponse.json({ error: "whatsapp_in_development", locked: true }, { status: 403, headers: noStore });
  }

  const now = new Date().toISOString();
  const patch = action === "revoke"
    ? { status: "revoked", revoked_at: now, revoked_by: user?.id ?? null, optin_code_hash: null, updated_at: now }
    : action === "suspend"
      ? { status: "suspended", suspended_at: now, suspended_by: user?.id ?? null, updated_at: now }
      : { scopes: sanitizeScopes(body?.scopes), updated_at: now };
  const { error } = await admin.from("rubi_whatsapp_identities").update(patch).eq("id", identityId);
  if (error) return NextResponse.json({ error: "update_failed" }, { status: 502, headers: noStore });
  await recordAuditEvent({
    organizationId: identity.organization_id, actorId: user?.id ?? null,
    eventType: `rubi.whatsapp.identity_${action}`, entityType: "rubi_whatsapp",
    entityId: identityId, metadata: { platformAdmin, executes: false }
  });
  return NextResponse.json({ ok: true }, { status: 200, headers: noStore });
}
