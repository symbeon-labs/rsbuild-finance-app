import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { consumeRateLimit } from "@/lib/api/rate-limit";
import { canAccessRubiAdvancedChannel } from "@/lib/rubi-context";
import { confirmRubiProposal, type RubiAuditRecord } from "@/lib/rubi-execution/engine";
import { resolveExecutionEnv, RUBI_CLIENT_AUDIT_EVENTS } from "@/lib/rubi-execution/policy";
import { createRubiPort, readRubiGrant, type RubiUserDb } from "@/lib/rubi-execution/supabase-port";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ proposalId: string }> }
) {
  const { proposalId } = await params;
  if (!UUID.test(proposalId)) return NextResponse.json({ error: "invalid_proposal" }, { status: 400 });
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "origin_forbidden" }, { status: 403 });
  }
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  if (!canAccessRubiAdvancedChannel(user.email)) {
    return NextResponse.json({ error: "rubi_channel_restricted" }, { status: 403 });
  }
  if (!consumeRateLimit(`${user.id}:/api/rubi/proposals`, 30)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const body = await request.json().catch(() => null) as { organizationId?: unknown; decision?: unknown } | null;
  const organizationId = typeof body?.organizationId === "string" ? body.organizationId : "";
  const decision = body?.decision === "confirm" || body?.decision === "decline" ? body.decision : null;
  if (!UUID.test(organizationId) || !decision) {
    return NextResponse.json({ error: "invalid_decision" }, { status: 400 });
  }

  const membership = await supabase
    .from("organization_memberships")
    .select("role")
    .eq("organization_id", organizationId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (membership.error || !membership.data) {
    return NextResponse.json({ error: "organization_access_denied" }, { status: 403 });
  }

  const db = supabase as unknown as RubiUserDb;
  const port = createRubiPort(db, organizationId);
  const proposal = await port.loadProposal(proposalId).catch(() => null);
  if (!proposal) return NextResponse.json({ error: "proposal_not_found" }, { status: 404 });
  const organization = await supabase.from("organizations").select("slug").eq("id", organizationId).maybeSingle();
  const grant = await readRubiGrant(db, organizationId).catch(() => null);

  const result = await confirmRubiProposal({
    proposal,
    decision,
    session: { organizationId, userId: user.id, role: String(membership.data.role) },
    port,
    env: resolveExecutionEnv(process.env),
    grant,
    organizationSlug: typeof organization.data?.slug === "string" ? organization.data.slug : null,
    audit: (event) => audit(db, event)
  });
  if (!result.ok) {
    const status = result.error === "papel_insuficiente" || result.error === "organizacao_divergente" || result.error === "execucao_desligada" ? 403
      : result.error === "dados_alterados" ? 409
      : 422;
    return NextResponse.json({ error: result.error }, { status, headers: { "Cache-Control": "private, no-store" } });
  }
  return NextResponse.json({
    ok: true,
    status: result.status,
    summary: result.summary,
    idempotent: result.idempotent
  }, { headers: { "Cache-Control": "private, no-store" } });
}

async function audit(db: RubiUserDb, event: RubiAuditRecord) {
  if (!RUBI_CLIENT_AUDIT_EVENTS.includes(event.eventType as typeof RUBI_CLIENT_AUDIT_EVENTS[number])) return;
  try {
    await db.rpc("record_rubi_tool_audit", {
      p_organization_id: event.organizationId,
      p_event_type: event.eventType,
      p_tool_name: event.tool,
      p_metadata: { params: event.params, result: event.result }
    });
  } catch {
    console.error(JSON.stringify({ event: "rubi_audit_failed", tool: event.tool }));
  }
}
