import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAuditEvent } from "@/lib/api/audit";
import { canContributeToProject } from "@/lib/project-access";
import { isValidDateWindow, parseDateField, parseReplanReason } from "@/lib/project-dates";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROJECT_KEY = /^[a-z][a-z0-9-]{1,62}$/;

async function recordProjectAccessEvent(
  projectId: string,
  userId: string,
  action: "view" | "edit",
  metadata: Record<string, unknown>
) {
  try {
    const admin = createAdminClient();
    const { error } = await admin.from("collaboration_access_logs").insert({
      project_id: projectId,
      user_id: userId,
      resource_type: "project",
      resource_id: projectId,
      action,
      metadata
    });
    if (error) {
      console.error(JSON.stringify({ event: "collaboration_access_log_write_failed", projectId, code: error.code }));
    }
  } catch (cause) {
    console.error(JSON.stringify({
      event: "collaboration_access_log_write_failed",
      projectId,
      reason: cause instanceof Error ? cause.message : "unknown"
    }));
  }
}

export async function GET(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "origin_forbidden" }, { status: 403 });
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }

  // Portfólio de projetos é informação interna da gestão RSBUILD.
  // Clientes finais não acessam mesmo possuindo grants de leitura em projetos próprios.
  const { data: rsbuildMembership, error: membershipError } = await supabase
    .from("organization_memberships")
    .select("role, organizations!inner(slug)")
    .eq("user_id", user.id)
    .eq("organizations.slug", "rsbuild")
    .maybeSingle();
  if (membershipError || !rsbuildMembership) {
    return NextResponse.json({ error: "project_portfolio_forbidden" }, { status: 403 });
  }

  // A visão institucional completa é exclusiva do Platform Admin. Para os
  // demais usuários, o portfólio é limitado aos projetos explicitamente
  // compartilhados com suas organizações clientes ou atribuídos diretamente.
  const { data: platformAdministrator } = await supabase.rpc("is_platform_administrator");
  let visibleProjectIds: Set<string> | null = null;
  const directProjectAccess = new Map<string, string>();
  const organizationProjectAccess = new Map<string, string>();
  if (platformAdministrator !== true) {
    const { data: clientMemberships, error: clientMembershipError } = await supabase
      .from("organization_memberships")
      .select("organization_id, organizations!inner(slug)")
      .eq("user_id", user.id)
      .neq("organizations.slug", "rsbuild");
    if (clientMembershipError) {
      return NextResponse.json({ error: "project_portfolio_unavailable" }, { status: 502 });
    }
    const clientOrganizationIds = (clientMemberships ?? []).map((membership: any) => membership.organization_id);
    const [sharedAccess, directMemberships] = await Promise.all([
      clientOrganizationIds.length
        ? supabase.from("project_organization_access").select("project_id, access_level").in("client_organization_id", clientOrganizationIds)
        : Promise.resolve({ data: [], error: null }),
      supabase.from("project_memberships").select("project_id, access_level").eq("user_id", user.id)
    ]);
    if (sharedAccess.error || directMemberships.error) {
      return NextResponse.json({ error: "project_portfolio_unavailable" }, { status: 502 });
    }
    for (const grant of sharedAccess.data ?? []) organizationProjectAccess.set(grant.project_id, grant.access_level);
    for (const grant of directMemberships.data ?? []) directProjectAccess.set(grant.project_id, grant.access_level);
    visibleProjectIds = new Set([...organizationProjectAccess.keys(), ...directProjectAccess.keys()]);
  }

  const { data, error } = await supabase
    .from("projects")
    .select(`
      id, project_key, name, client_display_name, client_organization_id, managing_organization_id, description, status,
      start_date, target_date, created_at, updated_at,
      engagement_type, budget_minor, currency, contract_start_date, contract_end_date, billing_model, hourly_rate_minor,
      project_dependencies (id, sprint_id, task_id, title, description, dependency_type, status, responsible_label, due_date, evidence_url),
      project_sprints (
        id, sprint_number, title, objective, completion_criteria, status, start_date, end_date, sort_order,
        project_tasks (id, title, description, acceptance_criteria, status, priority, due_date, responsible_label, sort_order,
          demand_source, estimated_hours, actual_hours, billing_rate_minor, sla_deadline, billed_amount_minor),
        project_deliverables (id, title, description, acceptance_criteria, version_label, status, resource_url, created_at)
      )
    `)
    .order("updated_at", { ascending: false });

  if (error) {
    console.error(JSON.stringify({ event: "rsbuild_project_portfolio_read_failed", code: error.code }));
    return NextResponse.json({ error: "project_portfolio_unavailable" }, { status: 502 });
  }

  const visibleRows = visibleProjectIds === null
    ? (data ?? [])
    : (data ?? []).filter((project: any) => visibleProjectIds?.has(project.id));
  const projects = visibleRows.map((project: any) => ({
    ...project,
    can_contribute: canContributeToProject({
      organizationRole: rsbuildMembership.role,
      directAccessLevel: directProjectAccess.get(project.id)
    }),
    project_sprints: [...(project.project_sprints ?? [])]
      .sort((a: any, b: any) => a.sort_order - b.sort_order || a.sprint_number - b.sprint_number)
      .map((sprint: any) => ({
        ...sprint,
        project_tasks: [...(sprint.project_tasks ?? [])].sort((a: any, b: any) => a.sort_order - b.sort_order),
        project_deliverables: sprint.project_deliverables ?? []
      }))
  }));

  return NextResponse.json({ projects }, {
    status: 200,
    headers: { "Cache-Control": "private, no-store" }
  });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "origin_forbidden" }, { status: 403 });
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  let body: Record<string, unknown>;
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }

  const clientOrganizationId = typeof body.clientOrganizationId === "string" ? body.clientOrganizationId : "";
  const projectKey = typeof body.projectKey === "string" ? body.projectKey.trim().toLowerCase() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const clientDisplayName = typeof body.clientDisplayName === "string" ? body.clientDisplayName.trim() : "";
  
  const isMinorAmount = (value: unknown): value is number =>
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
  const isCurrency = (value: unknown): value is string =>
    typeof value === "string" && /^[A-Za-z]{3}$/.test(value);

  const engagementType = ["internal", "client", "collaboration"].includes(String(body.engagementType)) ? String(body.engagementType) : "internal";
  const budgetMinor = isMinorAmount(body.budgetMinor) ? body.budgetMinor : null;
  const currency = isCurrency(body.currency) ? body.currency.toUpperCase() : "BRL";
  const contractStartDate = typeof body.contractStartDate === "string" ? body.contractStartDate : null;
  const contractEndDate = typeof body.contractEndDate === "string" ? body.contractEndDate : null;
  const billingModel = ["fixed", "hourly", "milestone"].includes(String(body.billingModel)) ? String(body.billingModel) : null;
  const hourlyRateMinor = isMinorAmount(body.hourlyRateMinor) ? body.hourlyRateMinor : null;

  if (!UUID.test(clientOrganizationId) || !PROJECT_KEY.test(projectKey) || !name || name.length > 200 || description.length > 5000) {
    return NextResponse.json({ error: "invalid_project_payload" }, { status: 400 });
  }

  // Verificar se usuário é owner/admin da organização managing (rsbuild)
  const { data: managingMembership, error: membershipError } = await supabase
    .from("organization_memberships")
    .select("role, organizations!inner(slug)")
    .eq("user_id", user.id)
    .eq("organizations.slug", "rsbuild")
    .maybeSingle();

  if (membershipError || !managingMembership || !["owner", "admin"].includes(managingMembership.role)) {
    return NextResponse.json({ error: "project_create_forbidden" }, { status: 403 });
  }

  const admin = createAdminClient();
  const { data: rsbuildOrg } = await admin
    .from("organizations")
    .select("id")
    .eq("slug", "rsbuild")
    .single();

  const { data: clientOrg } = await admin
    .from("organizations")
    .select("id, display_name")
    .eq("id", clientOrganizationId)
    .single();

  if (!rsbuildOrg || !clientOrg) {
    return NextResponse.json({ error: "organization_not_found" }, { status: 404 });
  }

  const { data, error } = await admin.from("projects").insert({
    managing_organization_id: rsbuildOrg.id,
    client_organization_id: clientOrg.id,
    client_display_name: clientDisplayName || clientOrg.display_name,
    project_key: projectKey,
    name,
    description,
    status: "planning",
    engagement_type: engagementType,
    budget_minor: budgetMinor,
    currency,
    contract_start_date: contractStartDate,
    contract_end_date: contractEndDate,
    billing_model: billingModel,
    hourly_rate_minor: hourlyRateMinor,
    created_by: user.id
  }).select("id, project_key, name, status, engagement_type").single();

  if (error) {
    const status = error.code === "23505" ? 409 : 422;
    return NextResponse.json({ error: "project_create_failed" }, { status });
  }

  // O grant da organização cliente permanece desativado até existir um portal
  // com projeção segura de dados; a RLS bloqueia leitura direta dos registros completos.
  await recordAuditEvent({
    organizationId: rsbuildOrg.id,
    actorId: user.id,
    actorEmail: user.email ?? null,
    eventType: "project.created",
    entityType: "project",
    entityId: data.id,
    metadata: { projectKey, name, clientOrganizationId, engagementType }
  });
  await recordProjectAccessEvent(data.id, user.id, "edit", { operation: "create" });

  return NextResponse.json({ project: data }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
}

export async function PATCH(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "origin_forbidden" }, { status: 403 });
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  let body: Record<string, unknown>;
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }

  const projectId = typeof body.projectId === "string" ? body.projectId : "";
  if (!UUID.test(projectId)) {
    return NextResponse.json({ error: "invalid_project_id" }, { status: 400 });
  }

  // Verificar permissão
  const { data: membership } = await supabase
    .from("organization_memberships")
    .select("role, organizations!inner(slug)")
    .eq("user_id", user.id)
    .eq("organizations.slug", "rsbuild")
    .maybeSingle();

  if (!membership || !["owner", "admin"].includes(membership.role)) {
    return NextResponse.json({ error: "project_update_forbidden" }, { status: 403 });
  }

  const isMinorAmount = (value: unknown): value is number =>
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
  const isCurrency = (value: unknown): value is string =>
    typeof value === "string" && /^[A-Za-z]{3}$/.test(value);

  if (typeof body.name === "string" && (!body.name.trim() || body.name.trim().length > 200)) {
    return NextResponse.json({ error: "invalid_project_name" }, { status: 400 });
  }
  if (typeof body.description === "string" && body.description.trim().length > 5000) {
    return NextResponse.json({ error: "invalid_project_description" }, { status: 400 });
  }
  if (typeof body.budgetMinor !== "undefined" && !isMinorAmount(body.budgetMinor)) {
    return NextResponse.json({ error: "invalid_budget" }, { status: 400 });
  }
  if (typeof body.hourlyRateMinor !== "undefined" && !isMinorAmount(body.hourlyRateMinor)) {
    return NextResponse.json({ error: "invalid_hourly_rate" }, { status: 400 });
  }
  if (typeof body.currency !== "undefined" && !isCurrency(body.currency)) {
    return NextResponse.json({ error: "invalid_currency" }, { status: 400 });
  }

  const updates: Record<string, unknown> = {};
  if (typeof body.name === "string") updates.name = body.name.trim();
  if (typeof body.description === "string") updates.description = body.description.trim();
  if (typeof body.status === "string" && ["planning", "active", "blocked", "completed", "archived"].includes(body.status)) {
    updates.status = body.status;
  }
  if (typeof body.engagementType === "string" && ["internal", "client", "collaboration"].includes(body.engagementType)) {
    updates.engagement_type = body.engagementType;
  }
  if (isMinorAmount(body.budgetMinor)) updates.budget_minor = body.budgetMinor;
  if (isCurrency(body.currency)) updates.currency = body.currency.toUpperCase();
  const dateFields = {
    start_date: parseDateField(body.startDate),
    target_date: parseDateField(body.targetDate),
    contract_start_date: parseDateField(body.contractStartDate),
    contract_end_date: parseDateField(body.contractEndDate)
  } as const;
  for (const parsed of Object.values(dateFields)) {
    if (parsed.present && !parsed.valid) {
      return NextResponse.json({ error: "invalid_project_date" }, { status: 400 });
    }
    if (parsed.present && parsed.valid) {
      const column = (Object.keys(dateFields) as (keyof typeof dateFields)[])
        .find((key) => dateFields[key] === parsed)!;
      updates[column] = parsed.value;
    }
  }
  const reason = parseReplanReason(body.reason);
  if (typeof body.billingModel === "string" && ["fixed", "hourly", "milestone"].includes(body.billingModel)) {
    updates.billing_model = body.billingModel;
  }
  if (isMinorAmount(body.hourlyRateMinor)) updates.hourly_rate_minor = body.hourlyRateMinor;

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "no_updates_provided" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: rsbuildOrg, error: rsbuildOrgError } = await admin
    .from("organizations")
    .select("id")
    .eq("slug", "rsbuild")
    .single();
  if (rsbuildOrgError || !rsbuildOrg?.id) {
    return NextResponse.json({ error: "managing_organization_unavailable" }, { status: 500 });
  }

  const { data: before, error: beforeError } = await admin.from("projects")
    .select("id, start_date, target_date, contract_start_date, contract_end_date")
    .eq("id", projectId)
    .maybeSingle();
  if (beforeError || !before) {
    return NextResponse.json({ error: "project_not_found" }, { status: 404 });
  }
  const merged = { ...before, ...updates } as Record<string, string | null>;
  if (!isValidDateWindow(merged.start_date ?? null, merged.target_date ?? null) ||
      !isValidDateWindow(merged.contract_start_date ?? null, merged.contract_end_date ?? null)) {
    return NextResponse.json({ error: "invalid_project_date_window" }, { status: 400 });
  }
  const datesChanged = Object.keys(dateFields).some(
    (column) => column in updates && updates[column] !== (before as Record<string, unknown>)[column]
  );
  if (datesChanged && !reason) {
    return NextResponse.json({ error: "replan_reason_required" }, { status: 400 });
  }

  const { data, error } = await admin.from("projects")
    .update(updates)
    .eq("id", projectId)
    .select("id, project_key, name, status, engagement_type, budget_minor, start_date, target_date, contract_start_date, contract_end_date")
    .single();

  if (error) {
    return NextResponse.json({ error: "project_update_failed" }, { status: 422 });
  }

  await recordAuditEvent({
    organizationId: rsbuildOrg.id,
    actorId: user.id,
    actorEmail: user.email ?? null,
    eventType: "project.updated",
    entityType: "project",
    entityId: projectId,
    metadata: {
      updates: Object.keys(updates),
      ...(datesChanged ? {
        reason,
        before: {
          start_date: before.start_date, target_date: before.target_date,
          contract_start_date: before.contract_start_date, contract_end_date: before.contract_end_date
        },
        after: {
          start_date: merged.start_date ?? null, target_date: merged.target_date ?? null,
          contract_start_date: merged.contract_start_date ?? null, contract_end_date: merged.contract_end_date ?? null
        }
      } : {})
    }
  });
  await recordProjectAccessEvent(projectId, user.id, "edit", { operation: "update", fields: Object.keys(updates) });

  return NextResponse.json({ project: data }, { status: 200, headers: { "Cache-Control": "private, no-store" } });
}
