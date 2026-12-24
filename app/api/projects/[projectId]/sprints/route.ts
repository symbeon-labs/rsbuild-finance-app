import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAuditEvent } from "@/lib/api/audit";
import { isValidDateWindow, parseDateField, parseReplanReason } from "@/lib/project-dates";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ projectId: string }> };

export async function POST(request: Request, context: RouteContext) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "origin_forbidden" }, { status: 403 });
  }

  const { projectId } = await context.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(projectId)) {
    return NextResponse.json({ error: "invalid_project" }, { status: 400 });
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  let body: Record<string, unknown>;
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";
  const objective = typeof body.objective === "string" ? body.objective.trim() : "";
  const completionCriteria = typeof body.completionCriteria === "string" ? body.completionCriteria.trim() : "";
  const sprintNumber = Number(body.sprintNumber);
  const startDate = typeof body.startDate === "string" && body.startDate ? body.startDate : null;
  const endDate = typeof body.endDate === "string" && body.endDate ? body.endDate : null;

  if (!title || title.length > 140 || objective.length > 3000 || completionCriteria.length > 3000 ||
      !Number.isSafeInteger(sprintNumber) || sprintNumber < 1 ||
      (startDate && !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) ||
      (endDate && !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) ||
      (startDate && endDate && endDate < startDate)) {
    return NextResponse.json({ error: "invalid_sprint_payload" }, { status: 400 });
  }

  const { data, error } = await supabase.from("project_sprints").insert({
    project_id: projectId,
    sprint_number: sprintNumber,
    title,
    objective,
    completion_criteria: completionCriteria,
    start_date: startDate,
    end_date: endDate,
    created_by: user.id
  }).select("id, sprint_number, title, objective, completion_criteria, status, start_date, end_date").single();

  if (error) {
    const status = error.code === "23505" ? 409 : error.code === "42501" ? 403 : 422;
    return NextResponse.json({ error: error.code === "23505" ? "sprint_number_conflict" : "sprint_create_failed" }, { status });
  }

  return NextResponse.json({ sprint: data }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
}

export async function PATCH(request: Request, context: RouteContext) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "origin_forbidden" }, { status: 403 });
  }
  const { projectId } = await context.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(projectId)) {
    return NextResponse.json({ error: "invalid_project" }, { status: 400 });
  }
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });

  let body: Record<string, unknown>;
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const sprintId = typeof body.sprintId === "string" ? body.sprintId : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sprintId)) {
    return NextResponse.json({ error: "invalid_sprint" }, { status: 400 });
  }

  const startField = parseDateField(body.startDate);
  const endField = parseDateField(body.endDate);
  const editsDates = startField.present || endField.present;
  const status = typeof body.status === "string" ? body.status : "";

  if (!editsDates) {
    if (!["planned","active","blocked","completed","cancelled"].includes(status)) {
      return NextResponse.json({ error: "invalid_sprint_status" }, { status: 400 });
    }
    const { data, error } = await supabase.from("project_sprints")
      .update({ status })
      .eq("id", sprintId)
      .eq("project_id", projectId)
      .select("id, status")
      .single();
    if (error) return NextResponse.json({ error: error.code === "42501" ? "project_access_denied" : "sprint_update_failed" }, { status: error.code === "42501" ? 403 : 404 });
    return NextResponse.json({ sprint: data }, { status: 200, headers: { "Cache-Control": "private, no-store" } });
  }

  // Editar janela é replanejamento governado: só gestão RSBUILD, motivo
  // obrigatório e antes/depois na auditoria. Histórico nunca é apagado.
  if ((startField.present && !startField.valid) || (endField.present && !endField.valid)) {
    return NextResponse.json({ error: "invalid_sprint_date" }, { status: 400 });
  }
  const reason = parseReplanReason(body.reason);
  if (!reason) return NextResponse.json({ error: "replan_reason_required" }, { status: 400 });
  if (status && !["planned","active","blocked","completed","cancelled"].includes(status)) {
    return NextResponse.json({ error: "invalid_sprint_status" }, { status: 400 });
  }
  const { data: membership } = await supabase
    .from("organization_memberships")
    .select("role, organizations!inner(slug)")
    .eq("user_id", user.id)
    .eq("organizations.slug", "rsbuild")
    .maybeSingle();
  if (!membership || !["owner", "admin"].includes(membership.role)) {
    return NextResponse.json({ error: "sprint_dates_forbidden" }, { status: 403 });
  }

  const admin = createAdminClient();
  const { data: before, error: beforeError } = await admin.from("project_sprints")
    .select("id, sprint_number, title, status, start_date, end_date, projects!inner(managing_organization_id)")
    .eq("id", sprintId)
    .eq("project_id", projectId)
    .maybeSingle();
  if (beforeError || !before) return NextResponse.json({ error: "sprint_not_found" }, { status: 404 });

  const nextStart = startField.present && startField.valid ? startField.value : before.start_date;
  const nextEnd = endField.present && endField.valid ? endField.value : before.end_date;
  if (!isValidDateWindow(nextStart, nextEnd)) {
    return NextResponse.json({ error: "invalid_sprint_date_window" }, { status: 400 });
  }

  const updates: Record<string, unknown> = { start_date: nextStart, end_date: nextEnd };
  if (status) updates.status = status;
  const { data, error } = await admin.from("project_sprints")
    .update(updates)
    .eq("id", sprintId)
    .eq("project_id", projectId)
    .select("id, sprint_number, title, status, start_date, end_date")
    .single();
  if (error) return NextResponse.json({ error: "sprint_update_failed" }, { status: 422 });

  const managingOrganizationId = (before as { projects?: { managing_organization_id?: string } })
    .projects?.managing_organization_id;
  if (managingOrganizationId) {
    await recordAuditEvent({
      organizationId: managingOrganizationId,
      actorId: user.id,
      actorEmail: user.email ?? null,
      eventType: "project.sprint_dates_updated",
      entityType: "project_sprint",
      entityId: sprintId,
      metadata: {
        projectId,
        sprintNumber: before.sprint_number,
        reason,
        before: { start_date: before.start_date, end_date: before.end_date, status: before.status },
        after: { start_date: nextStart, end_date: nextEnd, status: status || before.status }
      }
    });
  }
  return NextResponse.json({ sprint: data }, { status: 200, headers: { "Cache-Control": "private, no-store" } });
}
