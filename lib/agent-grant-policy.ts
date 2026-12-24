/**
 * Concessão operacional exige limite temporal e teto diário.
 * Registro antigo sem um dos dois não é "ativo" para executar, propor
 * aprovação ou contar como instância: fica visível como irregular até
 * a governança regularizar validade e teto. Fail-closed, sem migration.
 */
export type AgentGrantLimits = {
  status?: string | null;
  expires_at?: string | null;
  expiresAt?: string | null;
  daily_token_budget?: number | null;
  dailyTokenBudget?: number | null;
};

export type AgentGrantAssessment = {
  operational: boolean;
  issues: Array<"inactive" | "missing_expiry" | "expired" | "missing_daily_budget">;
  expiresAt: string | null;
  dailyTokenBudget: number | null;
};

export function assessAgentGrant(grant: AgentGrantLimits, now = new Date()): AgentGrantAssessment {
  const expiresAt = grant.expiresAt ?? grant.expires_at ?? null;
  const dailyTokenBudget = grant.dailyTokenBudget ?? grant.daily_token_budget ?? null;
  const issues: AgentGrantAssessment["issues"] = [];
  if (grant.status !== "active") issues.push("inactive");
  const expiry = expiresAt ? Date.parse(expiresAt) : Number.NaN;
  if (!expiresAt || !Number.isFinite(expiry)) issues.push("missing_expiry");
  else if (expiry <= now.getTime()) issues.push("expired");
  if (!Number.isInteger(dailyTokenBudget) || Number(dailyTokenBudget) <= 0) {
    issues.push("missing_daily_budget");
  }
  return {
    operational: issues.length === 0,
    issues,
    expiresAt,
    dailyTokenBudget: Number.isInteger(dailyTokenBudget) ? Number(dailyTokenBudget) : null,
  };
}

export const AGENT_GRANT_ISSUE_LABEL: Record<AgentGrantAssessment["issues"][number], string> = {
  inactive: "concessão inativa",
  missing_expiry: "sem validade definida",
  expired: "validade vencida",
  missing_daily_budget: "sem teto diário",
};

export function grantIssueSummary(grant: AgentGrantLimits, now = new Date()): string | null {
  const assessment = assessAgentGrant(grant, now);
  if (assessment.operational) return null;
  return assessment.issues.map((issue) => AGENT_GRANT_ISSUE_LABEL[issue]).join(" · ");
}
