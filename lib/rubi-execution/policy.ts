import type { Environment } from "../platform-authorization";
import { canApproveBatchSettlement, normalizeRole, type MemberRole } from "../permissions";
import type { RubiToolDefinition } from "./catalog";
import { assessAgentGrant } from "../agent-grant-policy";

export interface RubiExecutionEnv {
  globalKillSwitch: boolean;
  maxToolSteps: number;
  timeoutMs: number;
  dailyTokenBudget: number;
}

export interface RubiOrgGrant {
  status: string;
  capabilities: string[];
  expiresAt: string | null;
  dailyTokenBudget: number | null;
  accessMode?: string | null;
  entitledEnvironments?: string[] | null;
}

export type ExecutionGate =
  | { enabled: true; capabilities: string[]; dailyTokenBudget: number; reason: "ready" }
  | { enabled: false; capabilities: string[]; dailyTokenBudget: number; reason: string };

const TRUE_VALUES = new Set(["1", "true", "on", "yes"]);
export function parseExecutionEnvironment(value: unknown): Environment | null {
  return value === "production" || value === "qa" || value === "sandbox" ? value : null;
}

export const RUBI_USAGE_TOKEN_MAX = 8192;
export const RUBI_CLIENT_AUDIT_EVENTS = ["rubi.tool.requested", "rubi.tool.confirmed", "rubi.tool.read", "rubi.tool.rejected", "rubi.tool.failed"] as const;

export function acceptedUsageTokens(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > RUBI_USAGE_TOKEN_MAX) return 0;
  return value;
}

export function usageChunks(value: unknown): number[] {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) return [];
  const chunks: number[] = [];
  let remaining = Math.min(value, 2_000_000);
  while (remaining > 0) {
    const chunk = Math.min(RUBI_USAGE_TOKEN_MAX, remaining);
    chunks.push(chunk);
    remaining -= chunk;
  }
  return chunks;
}

export function resolveExecutionEnv(env: Record<string, string | undefined>): RubiExecutionEnv {
  return {
    globalKillSwitch: TRUE_VALUES.has((env.RUBI_EXECUTION_KILL_SWITCH ?? "").trim().toLowerCase()),
    maxToolSteps: clampInteger(env.RUBI_MAX_TOOL_STEPS, 4, 1, 8),
    timeoutMs: clampInteger(env.RUBI_TOOL_TIMEOUT_MS, 12_000, 1_000, 30_000),
    dailyTokenBudget: clampInteger(env.RUBI_DAILY_TOKEN_BUDGET, 20_000, 0, 2_000_000)
  };
}

export function evaluateOrgExecution(input: {
  env: RubiExecutionEnv;
  grant: RubiOrgGrant | null;
  now?: Date;
  environment?: Environment | null;
}): ExecutionGate {
  // Sem teto próprio da concessão não opera; com teto, vale o menor
  // entre concessão e ambiente (nenhum dos dois amplia o outro).
  const budget = input.grant?.dailyTokenBudget
    ? Math.min(input.grant.dailyTokenBudget, input.env.dailyTokenBudget)
    : 0;
  if (input.env.globalKillSwitch) {
    return { enabled: false, capabilities: [], dailyTokenBudget: budget, reason: "kill_switch_global" };
  }
  const grant = input.grant;
  if (!grant || grant.status !== "active") {
    return { enabled: false, capabilities: [], dailyTokenBudget: budget, reason: "org_desligada" };
  }
  const assessment = assessAgentGrant(grant, input.now ?? new Date());
  if (!assessment.operational) {
    const reason = assessment.issues.includes("expired") ? "grant_expirada"
      : assessment.issues.includes("missing_expiry") ? "grant_sem_validade"
      : "grant_sem_teto_diario";
    return { enabled: false, capabilities: [], dailyTokenBudget: budget, reason };
  }
  const environment = input.environment;
  if (!environment) {
    return { enabled: false, capabilities: [], dailyTokenBudget: budget, reason: "ambiente_nao_configurado" };
  }
  if (!grant.entitledEnvironments?.length || !grant.entitledEnvironments.includes(environment)) {
    return { enabled: false, capabilities: [], dailyTokenBudget: budget, reason: "ambiente_nao_habilitado" };
  }
  if (environment === "production" && grant.accessMode !== "contractual") {
    return { enabled: false, capabilities: [], dailyTokenBudget: budget, reason: "producao_exige_contrato" };
  }
  const capabilities = grant.capabilities.filter((item) => item.trim().length > 0);
  if (!capabilities.length) {
    return { enabled: false, capabilities: [], dailyTokenBudget: budget, reason: "sem_capacidades" };
  }
  return { enabled: true, capabilities, dailyTokenBudget: budget, reason: "ready" };
}

export function canConfirmRubiWrite(role: string | null | undefined, tool: RubiToolDefinition): boolean {
  const normalized = normalizeRole(role);
  if (tool.capability === "build_batch_settlement" && !canApproveBatchSettlement(normalized)) return false;
  if (tool.blocksOperator && normalized === "operator") return false;
  return tool.approvalRoles.includes(normalized);
}

export function canProposeRubiWrite(role: string | null | undefined): boolean {
  const normalized = normalizeRole(role);
  return normalized === "owner" || normalized === "admin" || normalized === "operator";
}

export function roleOf(role: string | null | undefined): MemberRole {
  return normalizeRole(role);
}

function clampInteger(value: string | undefined, fallback: number, min: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}
