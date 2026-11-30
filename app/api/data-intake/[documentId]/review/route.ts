import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAuditEvent } from "@/lib/api/audit";
import { requireOrgContext } from "@/lib/api/org-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ALLOWED = ["under_review", "accepted", "rejected"] as const;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ documentId: string }> }
) {
  const { documentId } = await params;
  if (!UUID.test(documentId)) return NextResponse.json({ error: "invalid_document" }, { status: 400 });

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }

  const body = payload as Record<string, unknown>;
  const organizationId = typeof body.organizationId === "string" ? body.organizationId : "";
  const nextStatus = typeof body.status === "string" ? body.status : "";
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 1000) : "";
  if (!ALLOWED.includes(nextStatus as typeof ALLOWED[number])) {
    return NextResponse.json({ error: "invalid_document_status" }, { status: 400 });
  }

  const guard = await requireOrgContext(request, organizationId, ["owner", "admin", "operator"], "finance");
  if (!guard.ok) return guard.response;

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("transition_organization_document", {
    p_organization_id: organizationId,
    p_document_id: documentId,
    p_actor_id: guard.ctx.userId,
    p_next_status: nextStatus,
    p_note: note || null
  });

  if (error) {
    const status = error.code === "P0002" ? 404
      : error.code === "22023" ? 409
      : 502;
    const code = error.message?.includes("document_not_found") ? "document_not_found"
      : error.message?.includes("invalid_document_transition") ? "invalid_document_transition"
      : error.message?.includes("invalid_document_status") ? "invalid_document_status"
      : "document_review_unavailable";
    console.error(JSON.stringify({ event: "data_intake_review_failed", organizationId, documentId, code: error.code }));
    return NextResponse.json({ error: code }, { status });
  }

  const transition = Array.isArray(data) ? data[0] : data;
  await recordAuditEvent({
    organizationId,
    actorId: guard.ctx.userId,
    actorEmail: guard.ctx.userEmail,
    eventType: `document.${nextStatus}`,
    entityType: "organization_document",
    entityId: documentId,
    metadata: { note: note || null }
  });

  return NextResponse.json({ transition }, {
    status: 200,
    headers: { "Cache-Control": "private, no-store" }
  });
}
