import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ projectId: string; sprintId: string }> };

async function recordTaskAccessEvent(
  projectId: string,
  taskId: string,
  userId: string,
  metadata: Record<string, unknown>
) {
  try {
    const admin = createAdminClient();
    const { error } = await admin.from("collaboration_access_logs").insert({
      project_id: projectId,
      user_id: userId,
      resource_type: "task",
      resource_id: taskId,
      action: "edit",
      metadata
    });
    if (error) {
      console.error(JSON.stringify({ event: "collaboration_access_log_write_failed", projectId, taskId, code: error.code }));
    }
  } catch (cause) {
    console.error(JSON.stringify({
      event: "collaboration_access_log_write_failed",
      projectId,
      taskId,
      reason: cause instanceof Error ? cause.message : "unknown"
    }));
  }
}

export async function POST(request: Request, context: RouteContext) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "origin_forbidden" }, { status: 403 });
  }

  const { projectId, sprintId } = await context.params;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuid.test(projectId) || !uuid.test(sprintId)) {
    return NextResponse.json({ error: "invalid_project_or_sprint" }, { status: 400 });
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
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const acceptanceCriteria = typeof body.acceptanceCriteria === "string" ? body.acceptanceCriteria.trim() : "";
  const responsibleLabel = typeof body.responsibleLabel === "string" ? body.responsibleLabel.trim() : "";
  const priority = ["low", "normal", "high", "critical"].includes(String(body.priority)) ? String(body.priority) : "normal";
  const demandSource = ["client", "internal", "dev"].includes(String(body.demandSource)) ? String(body.demandSource) : "internal";
  const hasEstimatedHours = body.estimatedHours !== undefined && body.estimatedHours !== null;
  const hasBillingRate = body.billingRateMinor !== undefined && body.billingRateMinor !== null;
  const isValidHours = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 999.99 &&
    Math.abs(value * 100 - Math.round(value * 100)) < 1e-8;
  const isValidMinorAmount = (value: unknown): value is number =>
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
  const estimatedHours = hasEstimatedHours && isValidHours(body.estimatedHours) ? body.estimatedHours : null;
  const billingRateMinor = hasBillingRate && isValidMinorAmount(body.billingRateMinor) ? body.billingRateMinor : null;
  const slaDeadline = typeof body.slaDeadline === "string" ? body.slaDeadline : null;

  if (!title || title.length > 180 || description.length > 3000 || acceptanceCriteria.length > 3000 || responsibleLabel.length > 160 ||
      (hasEstimatedHours && estimatedHours === null) || (hasBillingRate && billingRateMinor === null)) {
    return NextResponse.json({ error: "invalid_task_payload" }, { status: 400 });
  }

  const { data, error } = await supabase.from("project_tasks").insert({
    project_id: projectId,
    sprint_id: sprintId,
    title,
    description,
    acceptance_criteria: acceptanceCriteria,
    responsible_label: responsibleLabel,
    priority,
    demand_source: demandSource,
    estimated_hours: estimatedHours,
    billing_rate_minor: billingRateMinor,
    sla_deadline: slaDeadline,
    created_by: user.id
  }).select("id, title, description, acceptance_criteria, status, priority, due_date, responsible_label, demand_source, estimated_hours, billing_rate_minor, sla_deadline").single();

  if (error) {
    const status = error.code === "42501" ? 403 : 422;
    return NextResponse.json({ error: "task_create_failed" }, { status });
  }

  await recordTaskAccessEvent(projectId, data.id, user.id, { operation: "create" });
  return NextResponse.json({ task: data }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
}

export async function PATCH(request: Request, context: RouteContext) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "origin_forbidden" }, { status: 403 });
  }
  const { projectId, sprintId } = await context.params;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuid.test(projectId) || !uuid.test(sprintId)) {
    return NextResponse.json({ error: "invalid_project_or_sprint" }, { status: 400 });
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
  const taskId = typeof body.taskId === "string" ? body.taskId : "";
  const status = typeof body.status === "string" ? body.status : "";
  const hasStatus = Object.prototype.hasOwnProperty.call(body, "status");
  const hasActualHours = Object.prototype.hasOwnProperty.call(body, "actualHours");
  const hasBilledAmount = Object.prototype.hasOwnProperty.call(body, "billedAmountMinor");
  const isValidHours = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 999.99 &&
    Math.abs(value * 100 - Math.round(value * 100)) < 1e-8;
  const isValidMinorAmount = (value: unknown): value is number =>
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
  const validStatus = !hasStatus || ["todo","in_progress","blocked","review","done","cancelled"].includes(status);
  const validActualHours = !hasActualHours || body.actualHours === null || isValidHours(body.actualHours);
  const validBilledAmount = !hasBilledAmount || body.billedAmountMinor === null || isValidMinorAmount(body.billedAmountMinor);
  if (!uuid.test(taskId) || !validStatus || !validActualHours || !validBilledAmount ||
      (!hasStatus && !hasActualHours && !hasBilledAmount)) {
    return NextResponse.json({ error: "invalid_task_update" }, { status: 400 });
  }

  const updates: Record<string, unknown> = {};
  if (hasStatus) updates.status = status;
  if (hasActualHours) updates.actual_hours = body.actualHours;
  if (hasBilledAmount) updates.billed_amount_minor = body.billedAmountMinor;

  const { data, error } = await supabase.from("project_tasks")
    .update(updates)
    .eq("id", taskId)
    .eq("project_id", projectId)
    .eq("sprint_id", sprintId)
    .select("id, status, actual_hours, billed_amount_minor")
    .single();
  if (error) return NextResponse.json({ error: error.code === "42501" ? "project_access_denied" : "task_update_failed" }, { status: error.code === "42501" ? 403 : 404 });
  await recordTaskAccessEvent(projectId, taskId, user.id, { operation: "update", fields: Object.keys(updates) });
  return NextResponse.json({ task: data }, { status: 200, headers: { "Cache-Control": "private, no-store" } });
}
