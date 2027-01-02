import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { recordAuditEvent } from "@/lib/api/audit";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveManualSettlementTarget } from "@/lib/manual-settlement-target";

export const dynamic = "force-dynamic";

type SettlementInput = {
  titleId?: unknown;
  receivableTitleId?: unknown;
  payableTitleId?: unknown;
  direction?: unknown;
  amount?: unknown;
  amountMinor?: unknown;
  settlementDate?: unknown;
  date?: unknown;
  justification?: unknown;
  idempotencyKey?: unknown;
};

// `amount` é em reais (ex.: 1500.50); `amountMinor` já vem em centavos.
function toMinor(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.round(value * 100);
  }
  return null;
}

export async function POST(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  // Baixa manual não tem lastro de extrato: alçada owner/admin.
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin"], ["finance", "reconciliation"]);
  if (!guard.ok) return guard.response;
  const { userId, userEmail } = guard.ctx;
  // A RPC é trusted boundary: só service_role executa; a rota valida
  // identidade/membership/capability e injeta o ator verificado.
  const admin = createAdminClient();

  let body: { settlements?: SettlementInput[] };
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }

  const inputs = Array.isArray(body?.settlements) ? body.settlements : null;
  if (!inputs || !inputs.length || inputs.length > 50) {
    return NextResponse.json({ error: "invalid_settlements_payload" }, { status: 400 });
  }

  const results: Array<{ index: number; ok: boolean; idempotent?: boolean; error?: string; code?: string }> = [];
  let succeeded = 0;

  for (let i = 0; i < inputs.length; i++) {
    const item = inputs[i] ?? {};
    const target = resolveManualSettlementTarget(item);
    if (!target) {
      results.push({ index: i, ok: false, error: "invalid_settlement_title_direction" });
      continue;
    }
    const { direction, titleId } = target;

    const amountMinor = typeof item.amountMinor === "number" && Number.isSafeInteger(item.amountMinor) && item.amountMinor > 0
      ? item.amountMinor
      : toMinor(item.amount);
    const settlementDate = typeof item.settlementDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.settlementDate)
      ? item.settlementDate
      : typeof item.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.date) ? item.date : null;
    const justification = typeof item.justification === "string" ? item.justification.trim() : "";
    const idempotencyKey = typeof item.idempotencyKey === "string" ? item.idempotencyKey.trim() : "";

    if (!titleId || !amountMinor || !settlementDate || justification.length < 10 || idempotencyKey.length < 12) {
      results.push({ index: i, ok: false, error: "invalid_settlement_item_or_idempotency_key" });
      continue;
    }

    const { data, error } = await admin.rpc("confirm_manual_settlement", {
      p_actor_id: userId,
      p_organization_id: organizationId,
      p_title_id: titleId,
      p_direction: direction,
      p_amount_minor: amountMinor,
      p_date: settlementDate,
      p_justification: justification.slice(0, 2000),
      p_idempotency_key: idempotencyKey
    });

    if (error) {
      // Motivo nomeado: título já conferido contra movimento não baixa
      // manual por cima (mesma trava da baixa vinculada, no banco).
      const named = error.message?.includes("title_already_conferenced")
        ? "title_already_conferenced"
        : error.message?.includes("title_not_open")
          ? "title_not_open"
          : "settlement_failed";
      results.push({ index: i, ok: false, error: named, code: error.code });
      continue;
    }

    succeeded += 1;
    results.push({ index: i, ok: true, idempotent: Boolean((data as any)?.idempotent) });
  }

  if (succeeded > 0) {
    await recordAuditEvent({
      organizationId,
      actorId: userId,
      actorEmail: userEmail,
      eventType: "manual_settlement.created",
      entityType: "settlement",
      metadata: { submitted: inputs.length, succeeded, failed: inputs.length - succeeded }
    });
  }

  const allFailed = succeeded === 0;
  return NextResponse.json({
    processed: inputs.length,
    succeeded,
    failed: inputs.length - succeeded,
    results
  }, {
    status: allFailed ? 422 : 201,
    headers: { "Cache-Control": "private, no-store" }
  });
}
