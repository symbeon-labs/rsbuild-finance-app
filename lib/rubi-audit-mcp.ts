/**
 * Caixinha como porta MCP de auditoria — fundação governada.
 *
 * A Rubi Central (skill de auditoria) consome, por workspace, só
 * agregados e escalações em somente leitura. Cliente não tem acesso nem
 * visibilidade; escrita é recusada antes de qualquer leitura; capability
 * concedida, teto diário e auditoria por chamada. Fail-closed sempre.
 */

export const RUBI_AUDIT_MCP_CAPABILITY = "rubi_audit_mcp_read";
export const RUBI_AUDIT_MCP_DAILY_LIMIT = 100;

/** Ferramentas de leitura permitidas (allowlist fechada). */
export const RUBI_AUDIT_MCP_TOOLS = [
  { name: "audit.aggregates", description: "Agregados do workspace: propostas, aprovações, concessões, instância" },
  { name: "audit.escalations", description: "Escalações registradas para a Rubi Central" },
  { name: "audit.approvals", description: "Histórico de aprovações: quem, quando, o quê" }
] as const;

export type RubiAuditMcpRefusal =
  | "client_refused"
  | "capability_missing"
  | "write_refused"
  | "unknown_tool"
  | "daily_limit";

export function decideRubiAuditMcpCall(input: {
  isPlatformAdmin: boolean;
  hasCapability: boolean;
  tool: string;
  callsToday: number;
  dailyLimit?: number;
}): { allowed: boolean; refusal?: RubiAuditMcpRefusal } {
  // Cliente nunca acessa a caixinha — nem sabe que ela existe.
  if (!input.isPlatformAdmin) return { allowed: false, refusal: "client_refused" };
  if (!input.hasCapability) return { allowed: false, refusal: "capability_missing" };
  const tool = input.tool.trim();
  if (/^(write|update|delete|create|approve|reject|execute|settle)/i.test(tool)) {
    return { allowed: false, refusal: "write_refused" };
  }
  if (!RUBI_AUDIT_MCP_TOOLS.some((t) => t.name === tool)) {
    return { allowed: false, refusal: "unknown_tool" };
  }
  if (input.callsToday >= (input.dailyLimit ?? RUBI_AUDIT_MCP_DAILY_LIMIT)) {
    return { allowed: false, refusal: "daily_limit" };
  }
  return { allowed: true };
}

import { assessAgentGrant } from "./agent-grant-policy";

/** Capability só em concessão operacional: validade futura e teto diário. */
export function hasAuditMcpCapability(
  grants: { status?: string | null; expires_at?: string | null; daily_token_budget?: number | null; capabilities?: unknown }[],
  now = new Date()
): boolean {
  return grants.some((g) =>
    assessAgentGrant(g, now).operational &&
    Array.isArray(g.capabilities) &&
    g.capabilities.includes(RUBI_AUDIT_MCP_CAPABILITY)
  );
}
