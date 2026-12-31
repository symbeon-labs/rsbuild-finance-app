import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { recordAuditEvent } from "@/lib/api/audit";
import { resolveActors } from "@/lib/api/actor-names";
import { createAdminClient } from "@/lib/supabase/admin";
import { isDdaAggregateMovement } from "@/lib/dda-candidate-sets";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Confirma o conjunto DDA N:1 com título aberto numa transação só
 * (RPC confirm_dda_set_allocation): soma exata ao centavo, aberto
 * baixa pelo saldo, liquidado só confere dentro do conjunto, decisão
 * e auditoria com ator nomeado. Conjunto só de liquidados não passa
 * aqui — é a conferência separada. Nenhuma regra mora na rota: o
 * banco recusa divergência, reuso e dupla baixa com erro nomeado.
 */
export async function POST(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(
    request, organizationId, ["owner", "admin", "operator"], ["finance", "reconciliation"]);
  if (!guard.ok) return guard.response;
  const { userId, userEmail, supabase, role } = guard.ctx;
  const admin = createAdminClient();

  let body: any;
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }

  const movementId = typeof body.movementId === "string" ? body.movementId : "";
  const titleIds = Array.isArray(body.titleIds)
    && body.titleIds.every((x: any) => typeof x === "string" && UUID.test(x))
    ? body.titleIds as string[] : [];
  const idempotencyKey = typeof body.idempotencyKey === "string"
    && body.idempotencyKey.length >= 12 ? body.idempotencyKey : "";
  const justification = typeof body.justification === "string" ? body.justification.trim() : "";

  if (!UUID.test(movementId) || titleIds.length < 1 || titleIds.length > 8
      || new Set(titleIds).size !== titleIds.length || !idempotencyKey) {
    return NextResponse.json({ error: "invalid_dda_set_payload" }, { status: 422 });
  }
  if (justification.length < 10) {
    return NextResponse.json({ error: "justification_required" }, { status: 422 });
  }

  const { data: movement, error: movementError } = await supabase
    .from("financial_records").select("id,description,direction")
    .eq("organization_id", organizationId).eq("id", movementId).maybeSingle();
  if (movementError) {
    return NextResponse.json({ error: "dda_set_confirmation_failed" }, { status: 502 });
  }
  if (!movement) {
    return NextResponse.json({ error: "movement_not_found" }, { status: 422 });
  }
  if (!isDdaAggregateMovement(movement.description ?? "") || movement.direction !== "saída") {
    return NextResponse.json({ error: "dda_set_requires_dda_movement" }, { status: 422 });
  }

  const { data, error } = await admin.rpc("confirm_dda_set_allocation", {
    p_actor_id: userId,
    p_organization_id: organizationId,
    p_financial_record_id: movementId,
    p_title_ids: titleIds,
    p_idempotency_key: idempotencyKey,
    p_observation: justification
  });
  if (error) {
    const named = [
      "dda_set_amount_mismatch", "dda_set_all_settled_use_conference",
      "dda_set_requires_dda_movement", "dda_set_direction_mismatch",
      "title_already_conferenced", "title_has_active_settlement",
      "movement_already_decided", "movement_already_allocated",
      "idempotency_key_conflict", "title_not_open", "movement_not_pending"
    ].find((code) => (error.message ?? "").includes(code));
    const status = ["23514", "23505", "P0002"].includes(error.code ?? "") ? 409
      : error.code === "42501" ? 403 : error.code === "22023" ? 422 : 502;
    return NextResponse.json(
      { error: named ?? "dda_set_confirmation_failed", code: error.code }, { status });
  }

  const actors = await resolveActors(admin, organizationId, [userId]);
  const actor = actors.get(userId);
  await recordAuditEvent({
    organizationId, actorId: userId, actorEmail: userEmail,
    eventType: "dda_set_allocation.confirmed", entityType: "financial_record",
    entityId: movementId,
    metadata: {
      actorName: actor?.name ?? null,
      actorLabel: actor?.label ?? null,
      actorRole: role,
      movementId, titleIds, idempotencyKey,
      hasJustification: true, result: data
    }
  });
  return NextResponse.json({ ok: true, result: data },
    { headers: { "Cache-Control": "private, no-store" } });
}
