import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { recordAuditEvent } from "@/lib/api/audit";
import { createAdminClient } from "@/lib/supabase/admin";
export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export async function POST(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin", "operator"], ["finance", "reconciliation"]);
  if (!guard.ok) return guard.response;
  let body: any; try { body = await request.json(); } catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const { outgoingId, incomingId, decision } = body ?? {};
  if (!UUID.test(outgoingId ?? "") || !UUID.test(incomingId ?? "") || outgoingId === incomingId || !["confirm", "reject"].includes(decision)) {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }
  const admin = createAdminClient();
  const { data: records, error } = await admin.from("financial_records")
    .select("id,direction,status,amount_minor,account_id")
    .eq("organization_id", organizationId).in("id", [outgoingId, incomingId]);
  if (error || !records || records.length !== 2) return NextResponse.json({ error: "records_not_found" }, { status: 404 });
  const out = records.find((r: any) => r.id === outgoingId); const inc = records.find((r: any) => r.id === incomingId);
  if (!out || !inc || out.direction !== "saída" || inc.direction !== "entrada" || out.status !== "pendente" || inc.status !== "pendente" || out.account_id === inc.account_id || Math.abs(out.amount_minor - inc.amount_minor) > 1) {
    return NextResponse.json({ error: "pair_not_eligible" }, { status: 422 });
  }
  if (decision === "confirm") {
    const { error: upError } = await admin.from("financial_records")
      .update({ status: "ignorado", category: "Transferência interna" })
      .eq("organization_id", organizationId).in("id", [outgoingId, incomingId]).eq("status", "pendente");
    if (upError) return NextResponse.json({ error: "update_failed" }, { status: 500 });
  }
  await recordAuditEvent({
    organizationId, actorId: guard.ctx.userId, actorEmail: guard.ctx.userEmail,
    eventType: decision === "confirm" ? "reconciliation.internal_transfer_confirmed" : "reconciliation.internal_transfer_rejected",
    entityType: "financial_record", entityId: outgoingId,
    metadata: { outgoingId, incomingId, amountMinor: out.amount_minor }
  }).catch(() => undefined);
  return NextResponse.json({ ok: true, decision });
}
