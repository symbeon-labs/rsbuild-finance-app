import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Legacy settlement writes are disabled.
 * Bank-linked settlements must use the transactional allocation endpoint.
 * Manual settlements must use /api/reconciliation/manual-settlements,
 * which requires a justification and a stable idempotency key.
 */
export async function POST() {
  return NextResponse.json({
    error: "legacy_settlement_endpoint_disabled",
    detail: "Use the transactional bank-allocation endpoint or the justified manual-settlement endpoint."
  }, {
    status: 410,
    headers: { "Cache-Control": "private, no-store" }
  });
}
