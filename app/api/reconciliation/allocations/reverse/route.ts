import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { recordAuditEvent } from "@/lib/api/audit";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Estorno é operação destrutiva sobre saldo: alçada owner/admin.
export async function POST(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin"], ["finance", "reconciliation"]);
  if (!guard.ok) return guard.response;
  const { userId, userEmail } = guard.ctx;
  // RPC trusted boundary: só service_role executa; a rota injeta o ator.
  const admin = createAdminClient();

  let body: { reversals?: Array<{ direction?: unknown; settlementId?: unknown; allocationId?: unknown; justification?: unknown }> };
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }

  const inputs = Array.isArray(body?.reversals) ? body.reversals : null;
  if (!inputs || !inputs.length || inputs.length > 50) {
    return NextResponse.json({ error: "invalid_reversals_payload" }, { status: 400 });
  }

  const results: Array<{ index: number; ok: boolean; idempotent?: boolean; error?: string; code?: string }> = [];
  let succeeded = 0;

  for (let i = 0; i < inputs.length; i++) {
    const item = inputs[i] ?? {};
    const direction = item.direction === "payable" || item.direction === "receivable" ? item.direction : null;
    const settlementId = typeof item.settlementId === "string" && UUID.test(item.settlementId) ? item.settlementId
      : typeof item.allocationId === "string" && UUID.test(item.allocationId) ? item.allocationId
      : "";
    const justification = typeof item.justification === "string" ? item.justification.trim() : "";

    if (!direction || !settlementId || justification.length < 10) {
      results.push({ index: i, ok: false, error: "invalid_reversal_item" });
      continue;
    }

    const { data, error } = await admin.rpc("reverse_bank_title_allocation", {
      p_actor_id: userId,
      p_organization_id: organizationId,
      p_direction: direction,
      p_settlement_id: settlementId,
      p_justification: justification.slice(0, 2000)
    });

    if (error) {
      results.push({ index: i, ok: false, error: "reversal_failed", code: error.code });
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
      eventType: "settlement.reversed",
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
    status: allFailed ? 422 : 200,
    headers: { "Cache-Control": "private, no-store" }
  });
}
