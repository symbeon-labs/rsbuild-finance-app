import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { requireOrgContext } from "@/lib/api/org-guard";
import { recordAuditEvent } from "@/lib/api/audit";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAggregateMovement, resolveAllocationObservation } from "@/lib/reconciliation-rule";
import { authorizeBankSettlement } from "@/lib/settlement-authorization";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin", "operator"], ["finance", "reconciliation"]);
  if (!guard.ok) return guard.response;
  const { userId, userEmail, supabase, role } = guard.ctx;
  // RPC trusted boundary: só service_role executa; a rota injeta o ator.
  const admin = createAdminClient();
  let body: any;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const titleId = typeof body.titleId === "string" ? body.titleId : "";
  const direction = body.direction === "payable" || body.direction === "receivable" ? body.direction : null;
  const movementIds = Array.isArray(body.movementIds) && body.movementIds.every((x: any) => typeof x === "string") ? body.movementIds as string[] : [];
  const idempotencyKey = typeof body.idempotencyKey === "string" && body.idempotencyKey.length >= 12 ? body.idempotencyKey : randomUUID();
  // O status declarado pelo cliente é ignorado: a natureza da baixa (exata/parcial/divergente)
  // é derivada no servidor a partir do título e dos movimentos (P0 A1).
  if (!titleId || !direction || movementIds.length < 1 || movementIds.length > 10 || new Set(movementIds).size !== movementIds.length)
    return NextResponse.json({ error: "invalid_confirmation_payload" }, { status: 422 });
  // Memória do motor é obrigatória e persiste na baixa (p_observation do RPC).
  const justification = typeof body.justification === "string" ? body.justification.trim() : "";
  if (justification.length < 10) return NextResponse.json({ error: "justification_required" }, { status: 422 });
  const observation = resolveAllocationObservation(body);
  // Componente presente mas inválido é payload inválido, nunca zerado em
  // silêncio: desconto/juros/multa só entram como inteiro ≥ 0 em centavos.
  const minor = (v: any) => v === undefined ? 0 : Number.isInteger(v) && v >= 0 && v <= 100000000000 ? v : null;
  const interestMinor = minor(body.interestMinor), fineMinor = minor(body.fineMinor), discountMinor = minor(body.discountMinor);
  if (interestMinor === null || fineMinor === null || discountMinor === null)
    return NextResponse.json({ error: "invalid_confirmation_payload" }, { status: 422 });
  // P0 no servidor: agregado nunca baixa título a título, nem via API direta.
  const { data: movements, error: movementsError } = await supabase
    .from("financial_records")
    .select("id,description,amount_minor,transaction_date")
    .eq("organization_id", organizationId)
    .in("id", movementIds);
  if (movementsError) return NextResponse.json({ error: "allocation_confirmation_failed" }, { status: 502 });
  if (!movements || movements.length !== movementIds.length) return NextResponse.json({ error: "movement_not_found" }, { status: 422 });
  if (movements.some((m: any) => isAggregateMovement(m.description ?? "")))
    return NextResponse.json({ error: "aggregate_movement_not_settleable" }, { status: 422 });
  // Título lido do banco (saldo/vencimento), espelhando a seleção da RPC:
  // receivable legado ou de categoria payable não é título a receber.
  const titleTable = direction === "payable" ? "payable_titles" : "receivable_titles";
  let titleQuery = supabase
    .from(titleTable)
    .select("id,amount_minor,paid_amount_minor,balance_minor,due_date")
    .eq("organization_id", organizationId)
    .eq("id", titleId);
  if (direction === "receivable")
    titleQuery = titleQuery.is("legacy_migrated_at", null).or("category.is.null,category.neq.payable");
  const { data: title, error: titleError } = await titleQuery.maybeSingle();
  if (titleError) return NextResponse.json({ error: "allocation_confirmation_failed" }, { status: 502 });
  if (!title) return NextResponse.json({ error: "title_not_found" }, { status: 422 });
  const balanceMinor = Number(title.balance_minor ?? (Number(title.amount_minor) - Number(title.paid_amount_minor)));
  // Valor disponível dos movimentos como a RPC calcula (v_total): valor
  // menos o já alocado na tabela da direção.
  const usageTable = direction === "payable" ? "payable_payment_allocations" : "settlements";
  let usageQuery = supabase
    .from(usageTable)
    .select("financial_record_id,amount_minor")
    .eq("organization_id", organizationId)
    .in("financial_record_id", movementIds);
  usageQuery = direction === "payable"
    ? usageQuery.eq("status", "confirmed")
    : usageQuery.in("status", ["confirmada", "exportada"]);
  const { data: usage, error: usageError } = await usageQuery;
  if (usageError) return NextResponse.json({ error: "allocation_confirmation_failed" }, { status: 502 });
  const usedByMovement = new Map<string, number>();
  for (const row of usage ?? [])
    usedByMovement.set(row.financial_record_id, (usedByMovement.get(row.financial_record_id) ?? 0) + Number(row.amount_minor));
  const movementTotalMinor = movements.reduce(
    (sum: number, m: any) => sum + Number(m.amount_minor) - (usedByMovement.get(m.id) ?? 0), 0);
  const latestMovementDate = movements.reduce(
    (latest: string | null, m: any) => !latest || String(m.transaction_date) > latest ? String(m.transaction_date) : latest, null);
  // Alçada derivada: parcial/divergente, desconto, multa ou juros acima
  // do presumido vencido exigem Owner/Admin — o que o cliente declarou
  // como status não entra na decisão.
  const authorization = authorizeBankSettlement({
    role,
    balanceMinor,
    dueDate: title.due_date ?? null,
    movementTotalMinor,
    latestMovementDate,
    interestMinor,
    fineMinor,
    discountMinor,
  });
  if (!authorization.allowed)
    return NextResponse.json({
      error: "insufficient_role",
      detail: "Baixa parcial/divergente ou com desconto, multa ou juros acima do presumido exige Owner ou Admin.",
      reasons: authorization.reasons,
    }, { status: 403 });
  const { data, error } = await admin.rpc("confirm_bank_title_allocation", {
    p_actor_id: userId, p_organization_id: organizationId, p_title_id: titleId,
    p_direction: direction, p_movement_ids: movementIds, p_idempotency_key: idempotencyKey,
    p_observation: observation, p_interest_minor:interestMinor, p_fine_minor: fineMinor,
    p_discount_minor: discountMinor,
  });
  if (error) {
    const status = ["23514", "23505", "P0002"].includes(error.code ?? "") ? 409 : error.code === "42501" ? 403 : 502;
    return NextResponse.json({ error: "allocation_confirmation_failed", code: error.code }, { status });
  }
  await recordAuditEvent({
    organizationId, actorId: userId, actorEmail: userEmail,
    eventType: "bank_title_allocation.confirmed", entityType: "financial_title",
    metadata: {
      titleId, direction, movementIds, idempotencyKey, hasJustification: true,
      interestMinor, fineMinor, discountMinor,
      derived: {
        balanceMinor, movementTotalMinor,
        executiveRequired: authorization.executiveRequired,
        reasons: authorization.reasons,
      },
      result: data,
    },
  });
  return NextResponse.json({ ok: true, result: data }, { headers: { "Cache-Control": "private, no-store" } });
}
