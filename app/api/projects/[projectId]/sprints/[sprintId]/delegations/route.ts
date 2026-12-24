import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAuditEvent } from "@/lib/api/audit";
import {
  canTransitionDelegation,
  validateDelegationScope,
  validateDeliveryEvidence
} from "@/lib/sprint-delegation";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ projectId: string; sprintId: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const COLUMNS = "id, project_id, sprint_id, workspace_organization_id, objective, allowed, forbidden, done_criteria, due_date, agent_kind, agent_label, status, evidence, progress_note, proposed_by, approved_by, approved_at, delivered_at, accepted_by, accepted_at, created_at, updated_at";

async function requireRsbuildManager() {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { error: NextResponse.json({ error: "unauthenticated" }, { status: 401 }) };
  const { data: membership } = await supabase
    .from("organization_memberships")
    .select("role, organization_id, organizations!inner(slug)")
    .eq("user_id", user.id)
    .eq("organizations.slug", "rsbuild")
    .maybeSingle();
  if (!membership || !["owner", "admin"].includes(membership.role)) {
    return { error: NextResponse.json({ error: "delegation_forbidden" }, { status: 403 }) };
  }
  return { user, organizationId: membership.organization_id as string };
}

function originForbidden(request: Request) {
  const origin = request.headers.get("origin");
  return origin && origin !== new URL(request.url).origin;
}

export async function GET(request: Request, context: RouteContext) {
  if (originForbidden(request)) return NextResponse.json({ error: "origin_forbidden" }, { status: 403 });
  const { projectId, sprintId } = await context.params;
  if (!UUID.test(projectId) || !UUID.test(sprintId)) return NextResponse.json({ error: "invalid_ids" }, { status: 400 });
  const auth = await requireRsbuildManager();
  if ("error" in auth) return auth.error;
  const admin = createAdminClient();
  const { data, error } = await admin.from("project_sprint_delegations")
    .select(COLUMNS).eq("project_id", projectId).eq("sprint_id", sprintId)
    .order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: "delegations_unavailable", detail: "migration pendente ou tabela indisponível" }, { status: 502 });
  return NextResponse.json({ delegations: data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request, context: RouteContext) {
  if (originForbidden(request)) return NextResponse.json({ error: "origin_forbidden" }, { status: 403 });
  const { projectId, sprintId } = await context.params;
  if (!UUID.test(projectId) || !UUID.test(sprintId)) return NextResponse.json({ error: "invalid_ids" }, { status: 400 });
  const auth = await requireRsbuildManager();
  if ("error" in auth) return auth.error;
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const input = {
    objective: typeof body.objective === "string" ? body.objective.trim() : "",
    workspaceOrganizationId: typeof body.workspaceOrganizationId === "string" ? body.workspaceOrganizationId : "",
    allowed: typeof body.allowed === "string" ? body.allowed.trim() : "",
    forbidden: typeof body.forbidden === "string" ? body.forbidden.trim() : "",
    dueDate: typeof body.dueDate === "string" && body.dueDate ? body.dueDate : null,
    doneCriteria: typeof body.doneCriteria === "string" ? body.doneCriteria.trim() : "",
    agentKind: typeof body.agentKind === "string" ? body.agentKind : "",
    agentLabel: typeof body.agentLabel === "string" ? body.agentLabel.trim() : ""
  };
  const invalid = validateDelegationScope(input);
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 });

  const admin = createAdminClient();
  const { data: sprint } = await admin.from("project_sprints")
    .select("id").eq("id", sprintId).eq("project_id", projectId).maybeSingle();
  if (!sprint) return NextResponse.json({ error: "sprint_not_found" }, { status: 404 });

  const { data, error } = await admin.from("project_sprint_delegations").insert({
    project_id: projectId, sprint_id: sprintId,
    workspace_organization_id: input.workspaceOrganizationId,
    objective: input.objective, allowed: input.allowed, forbidden: input.forbidden,
    done_criteria: input.doneCriteria, due_date: input.dueDate,
    agent_kind: input.agentKind, agent_label: input.agentLabel,
    status: "proposed", proposed_by: auth.user.id
  }).select(COLUMNS).single();
  if (error) return NextResponse.json({ error: "delegation_create_failed", detail: "migration pendente ou escopo inválido" }, { status: 502 });

  await recordAuditEvent({
    organizationId: auth.organizationId, actorId: auth.user.id, actorEmail: auth.user.email ?? null,
    eventType: "sprint_delegation.proposed", entityType: "project_sprint_delegation", entityId: data.id,
    metadata: { projectId, sprintId, agentKind: input.agentKind, agentLabel: input.agentLabel, workspaceOrganizationId: input.workspaceOrganizationId }
  });
  return NextResponse.json({ delegation: data }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
}

export async function PATCH(request: Request, context: RouteContext) {
  if (originForbidden(request)) return NextResponse.json({ error: "origin_forbidden" }, { status: 403 });
  const { projectId, sprintId } = await context.params;
  if (!UUID.test(projectId) || !UUID.test(sprintId)) return NextResponse.json({ error: "invalid_ids" }, { status: 400 });
  const auth = await requireRsbuildManager();
  if ("error" in auth) return auth.error;
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const delegationId = typeof body.delegationId === "string" ? body.delegationId : "";
  const status = typeof body.status === "string" ? body.status : "";
  const evidence = typeof body.evidence === "string" ? body.evidence.trim() : "";
  const progressNote = typeof body.progressNote === "string" ? body.progressNote.trim().slice(0, 2000) : "";
  if (!UUID.test(delegationId)) return NextResponse.json({ error: "invalid_delegation" }, { status: 400 });

  const admin = createAdminClient();
  const { data: current } = await admin.from("project_sprint_delegations")
    .select(COLUMNS).eq("id", delegationId).eq("project_id", projectId).eq("sprint_id", sprintId).maybeSingle();
  if (!current) return NextResponse.json({ error: "delegation_not_found" }, { status: 404 });

  // Só registro de progresso, sem mudar status.
  if (!status && progressNote) {
    const { data, error } = await admin.from("project_sprint_delegations")
      .update({ progress_note: progressNote, updated_at: new Date().toISOString() })
      .eq("id", delegationId).select(COLUMNS).single();
    if (error) return NextResponse.json({ error: "delegation_update_failed" }, { status: 502 });
    await recordAuditEvent({
      organizationId: auth.organizationId, actorId: auth.user.id, actorEmail: auth.user.email ?? null,
      eventType: "sprint_delegation.progress", entityType: "project_sprint_delegation", entityId: delegationId,
      metadata: { projectId, sprintId, progressNote }
    });
    return NextResponse.json({ delegation: data }, { headers: { "Cache-Control": "private, no-store" } });
  }

  if (!canTransitionDelegation(current.status, status)) {
    return NextResponse.json({ error: "invalid_transition", detail: `${current.status} → ${status}` }, { status: 409 });
  }
  // Quem propõe não aprova a própria delegação.
  if (status === "approved" && current.proposed_by === auth.user.id) {
    return NextResponse.json({ error: "proposer_cannot_approve" }, { status: 403 });
  }
  const finalEvidence = evidence || current.evidence || "";
  if (status === "delivered" || status === "accepted") {
    const invalid = validateDeliveryEvidence(finalEvidence);
    if (invalid) return NextResponse.json({ error: invalid }, { status: 400 });
  }

  const now = new Date().toISOString();
  const updates: Record<string, unknown> = { status, updated_at: now };
  if (evidence) updates.evidence = evidence;
  if (progressNote) updates.progress_note = progressNote;
  if (status === "approved") { updates.approved_by = auth.user.id; updates.approved_at = now; }
  if (status === "delivered") updates.delivered_at = now;
  if (status === "accepted") { updates.accepted_by = auth.user.id; updates.accepted_at = now; }

  const { data, error } = await admin.from("project_sprint_delegations")
    .update(updates).eq("id", delegationId).eq("status", current.status).select(COLUMNS).single();
  if (error) return NextResponse.json({ error: "delegation_update_failed" }, { status: 502 });

  await recordAuditEvent({
    organizationId: auth.organizationId, actorId: auth.user.id, actorEmail: auth.user.email ?? null,
    eventType: `sprint_delegation.${status}`, entityType: "project_sprint_delegation", entityId: delegationId,
    metadata: { projectId, sprintId, from: current.status, agentKind: current.agent_kind, evidence: finalEvidence || undefined }
  });
  return NextResponse.json({ delegation: data }, { headers: { "Cache-Control": "private, no-store" } });
}
