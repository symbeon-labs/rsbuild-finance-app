import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { requireOrgContext } from "@/lib/api/org-guard";
import { recordAuditEvent } from "@/lib/api/audit";
import { createAdminClient } from "@/lib/supabase/admin";
export const dynamic = "force-dynamic";

/**
 * Confirma a baixa vinculada ao extrato (alocação título↔movimento).
 *
 * Justificativa é obrigatória e persiste na alocação (observation) e na
 * auditoria: no match exato ela é a memória automática do motor; na
 * exceção (parcial/editado) é o texto manual do operador. Antes desta
 * rota lê-la, a justificativa enviada pela tela era descartada.
 *
 * `amountMinor` só vem quando o operador editou o valor para menos que o
 * movimento; a RPC valida o teto (saldo do título e disponível do
 * movimento) na transação. Sem a migration do valor editável aplicada, a
 * RPC nova não existe: baixa integral cai na assinatura anterior e valor
 * editado falha fechado com código próprio, sem baixar nada.
 */
export async function POST(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin", "operator"], ["finance", "reconciliation"]);
  if (!guard.ok) return guard.response;
  const { userId, userEmail } = guard.ctx;
  // RPC trusted boundary: só service_role executa; a rota injeta o ator.
  const admin = createAdminClient();

  let body: any;
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }

  const titleId = typeof body.titleId === "string" ? body.titleId : "";
  const direction = body.direction === "payable" || body.direction === "receivable" ? body.direction : null;
  const movementIds = Array.isArray(body.movementIds) && body.movementIds.every((x: any) => typeof x === "string")
    ? body.movementIds as string[] : [];
  const idempotencyKey = typeof body.idempotencyKey === "string" && body.idempotencyKey.length >= 12
    ? body.idempotencyKey : randomUUID();
  const justification = typeof body.justification === "string" ? body.justification.trim() : "";
  const amountMinor = body.amountMinor === undefined || body.amountMinor === null
    ? null
    : Number.isSafeInteger(body.amountMinor) && body.amountMinor > 0 ? body.amountMinor as number : undefined;

  if (!titleId || !direction || !["exact", "partial", "grouped"].includes(String(body.status))
    || movementIds.length < 1 || movementIds.length > 10
    || new Set(movementIds).size !== movementIds.length
    || amountMinor === undefined
    || (amountMinor !== null && movementIds.length !== 1)) {
    return NextResponse.json({ error: "invalid_confirmation_payload" }, { status: 422 });
  }
  if (justification.length < 10) {
    return NextResponse.json({ error: "justification_required" }, { status: 422 });
  }

  // Justificativa primeiro: o corte de 1000 da alocação nunca a amputa.
  const baseObservation = typeof body.observation === "string" ? body.observation.trim() : "";
  const observation = `Justificativa: ${justification.slice(0, 900)}${baseObservation ? ` · ${baseObservation}` : ""}`.slice(0, 1000);

  const rpcArgs = {
    p_actor_id: userId,
    p_organization_id: organizationId,
    p_title_id: titleId,
    p_direction: direction,
    p_movement_ids: movementIds,
    p_idempotency_key: idempotencyKey,
    p_observation: observation
  };
  let { data, error } = await admin.rpc("confirm_bank_title_allocation", {
    ...rpcArgs,
    p_amount_minor: amountMinor
  });
  // PGRST202/42883: assinatura com p_amount_minor ainda não migrada.
  if (error && (error.code === "PGRST202" || error.code === "42883")) {
    if (amountMinor !== null) {
      return NextResponse.json(
        { error: "editable_amount_migration_pending", code: error.code },
        { status: 409 }
      );
    }
    ({ data, error } = await admin.rpc("confirm_bank_title_allocation", rpcArgs));
  }
  if (error) {
    const status = ["23514", "23505", "P0002", "22023"].includes(error.code ?? "") ? 409
      : error.code === "42501" ? 403 : 502;
    return NextResponse.json({ error: "allocation_confirmation_failed", code: error.code }, { status });
  }

  await recordAuditEvent({
    organizationId,
    actorId: userId,
    actorEmail: userEmail,
    eventType: "bank_title_allocation.confirmed",
    entityType: "financial_title",
    metadata: { titleId, direction, movementIds, idempotencyKey, amountMinor, justification, result: data }
  });
  return NextResponse.json({ ok: true, result: data }, { headers: { "Cache-Control": "private, no-store" } });
}
