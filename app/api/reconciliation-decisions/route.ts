import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const DECISION_TYPES = new Set(["manual_match", "unmatch", "erp_match"]);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type DecisionInput = {
  financialRecordId?: unknown;
  erpMovementId?: unknown;
  decisionType?: unknown;
  counterpartLabel?: unknown;
  justification?: unknown;
};

export async function POST(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(
    request,
    organizationId,
    ["owner", "admin", "operator"],
    "reconciliation"
  );
  if (!guard.ok) return guard.response;
  const { userId } = guard.ctx;

  let body: { decisions?: DecisionInput[] };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const inputs = Array.isArray(body?.decisions) ? body.decisions : null;
  if (!inputs || inputs.length < 1 || inputs.length > 500) {
    return NextResponse.json({ error: "invalid_decisions_payload" }, { status: 400 });
  }

  const invalid = inputs.some((decision) => {
    const recordId = decision.financialRecordId;
    const erpId = decision.erpMovementId;
    const type = String(decision.decisionType);
    return !DECISION_TYPES.has(type)
      || typeof recordId !== "string" || !UUID_PATTERN.test(recordId)
      || (type !== "unmatch" && (typeof erpId !== "string" || !UUID_PATTERN.test(erpId)))
      || (type === "unmatch" && erpId !== undefined && erpId !== null && erpId !== "")
      || (decision.counterpartLabel !== undefined && decision.counterpartLabel !== null
        && typeof decision.counterpartLabel !== "string")
      || (decision.justification !== undefined && decision.justification !== null
        && typeof decision.justification !== "string");
  });
  if (invalid) {
    return NextResponse.json({ error: "invalid_decisions_payload" }, { status: 422 });
  }

  const normalized = inputs.map((decision) => ({
    financialRecordId: decision.financialRecordId as string,
    erpMovementId: typeof decision.erpMovementId === "string" ? decision.erpMovementId : null,
    decisionType: String(decision.decisionType),
    counterpartLabel: typeof decision.counterpartLabel === "string"
      ? decision.counterpartLabel.slice(0, 200)
      : null,
    justification: typeof decision.justification === "string"
      ? decision.justification.slice(0, 2000).trim()
      : null
  }));

  // All business invariants are revalidated inside the database transaction.
  // A reconciliation decision never settles a title or changes the ledger status.
  const admin = createAdminClient();
  const { data: insertedCount, error } = await admin.rpc(
    "apply_reconciliation_decisions_trusted",
    {
      p_actor_id: userId,
      p_organization_id: organizationId,
      p_decisions: normalized
    }
  );

  if (error || typeof insertedCount !== "number") {
    console.error(JSON.stringify({
      event: "rsbuild_reconciliation_decisions_commit_failed",
      organizationId,
      code: error?.code ?? "invalid_rpc_response"
    }));
    const status = error?.code === "42501" ? 403
      : error?.code === "P0002" ? 404
      : error?.code === "22023" ? 422
      : error?.code === "23505" ? 409
      : 502;
    return NextResponse.json({ error: "decisions_commit_failed" }, { status });
  }

  return NextResponse.json({ insertedCount }, {
    status: 201,
    headers: { "Cache-Control": "private, no-store" }
  });
}
