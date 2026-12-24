import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { getAdminClient } from "@/lib/supabase/admin";
import {
  RUBI_AUDIT_MCP_TOOLS,
  decideRubiAuditMcpCall,
  hasAuditMcpCapability
} from "@/lib/rubi-audit-mcp";

export const dynamic = "force-dynamic";

/**
 * Porta MCP de auditoria da caixinha: somente leitura, agregados e
 * escalações do workspace para a skill de auditoria da Rubi Central.
 * Só papel RSBUILD (owner/admin da organização rsbuild) + capability
 * concedida; cliente recebe recusa sem visibilidade da porta.
 * Toda chamada — permitida ou recusada — é auditada.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const organizationId = String(body.organizationId ?? "");
  const tool = String(body.tool ?? "");
  const guard = await requireOrgContext(request, organizationId);
  if (!guard.ok) return guard.response;

  const admin = getAdminClient();
  if (!admin) return NextResponse.json({ error: "audit_mcp_unavailable" }, { status: 502 });

  let isPlatformAdmin = false;
  try {
    const { data } = await admin
      .from("organization_memberships")
      .select("role, organizations!inner(slug)")
      .eq("user_id", guard.ctx.userId)
      .in("role", ["owner", "admin"])
      .eq("organizations.slug", "rsbuild")
      .maybeSingle();
    isPlatformAdmin = Boolean(data);
  } catch { isPlatformAdmin = false; }

  const since = new Date(); since.setHours(0, 0, 0, 0);
  const [grantsRes, callsRes] = await Promise.all([
    admin.from("agent_organization_grants")
      .select("status, expires_at, daily_token_budget, capabilities")
      .eq("organization_id", organizationId).limit(100),
    admin.from("audit_events").select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("event_type", "rubi.audit_mcp.call")
      .gte("occurred_at", since.toISOString())
  ]);
  const decision = decideRubiAuditMcpCall({
    isPlatformAdmin,
    hasCapability: hasAuditMcpCapability(grantsRes.data ?? []),
    tool,
    callsToday: callsRes.count ?? 0
  });

  await admin.from("audit_events").insert({
    organization_id: organizationId, actor_id: guard.ctx.userId,
    event_type: "rubi.audit_mcp.call", entity_type: "rubi_audit_mcp",
    entity_id: null,
    metadata: { tool, allowed: decision.allowed, refusal: decision.refusal ?? null, executes: false },
    actor_kind: "agent"
  });

  if (!decision.allowed) {
    return NextResponse.json({ error: decision.refusal }, { status: 403 });
  }

  if (tool === "audit.escalations") {
    const { data } = await admin.from("audit_events")
      .select("occurred_at, event_type")
      .eq("organization_id", organizationId)
      .ilike("event_type", "%escalation%")
      .order("occurred_at", { ascending: false }).limit(50);
    return NextResponse.json({ tool, escalations: data ?? [] });
  }
  if (tool === "audit.approvals") {
    const { data } = await admin.from("agent_action_proposals")
      .select("title, status, decided_at, executed_at")
      .eq("organization_id", organizationId)
      .not("decided_at", "is", null)
      .order("decided_at", { ascending: false }).limit(50);
    return NextResponse.json({ tool, approvals: data ?? [] });
  }
  // audit.aggregates: só contagens, nunca detalhe cru do cliente.
  const count = async (table: string, apply: (q: any) => any) => {
    const { count: total } = await apply(
      admin.from(table).select("id", { count: "exact", head: true }).eq("organization_id", organizationId)
    );
    return total ?? 0;
  };
  return NextResponse.json({
    tool,
    aggregates: {
      pendingProposals: await count("agent_action_proposals", (q) => q.eq("status", "pending")),
      approvedProposals: await count("agent_action_proposals", (q) => q.eq("status", "approved")),
      executedProposals: await count("agent_action_proposals", (q) => q.eq("status", "executed")),
      activeGrants: await count("agent_organization_grants", (q) => q.eq("status", "active")),
      pendingMovements: await count("financial_records", (q) => q.eq("status", "pendente"))
    },
    tools: RUBI_AUDIT_MCP_TOOLS.map((t) => t.name)
  });
}
