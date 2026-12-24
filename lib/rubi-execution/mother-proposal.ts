/**
 * Proposta aprovável da Rubi mãe a partir da candidata da Decisão.
 *
 * A candidata nunca executa: ela pousa em agent_action_proposals como
 * proposta do agente (requested_by nulo na RPC), com capability de leitura
 * do grant da mãe, payload/preview só com contagens anonimizadas e
 * executes=false. Dedupe por ação + fato determinístico: clicar de novo com
 * o mesmo fato reutiliza a proposta pendente, sem duplicar a fila.
 */
import { createHash } from "node:crypto";
import {
  deterministicGovernanceAction,
  JEV_GOVERNANCE_ACTION_LABEL,
  type DeterministicGovernanceSummary,
  type JevGovernanceAction,
  type JevGovernanceProposal
} from "./jev-governance";

export const MOTHER_DECISION_TOOL = "decisao_governanca_mae";
export const MOTHER_DECISION_CAPABILITY = "generate_executive_memo";
export const MOTHER_PROPOSAL_TTL_DAYS = 7;

export type MotherProposalNextStep =
  | "agents-proposals"
  | "agents-grants"
  | "agents-configuration"
  | "agents-brain";

export function motherProposalNextStep(action: JevGovernanceAction): MotherProposalNextStep {
  switch (action) {
    case "revisar_propostas_pendentes":
      return "agents-proposals";
    case "revisar_concessoes":
      return "agents-grants";
    case "completar_credenciais":
      return "agents-configuration";
    case "aguardar":
      return "agents-brain";
  }
}

/** JSON canônico (chaves ordenadas) para hash/fingerprint estáveis. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export interface MotherProposalDraft {
  toolName: string;
  capability: string;
  action: JevGovernanceAction;
  deterministicAction: JevGovernanceAction;
  divergesFromDeterministic: boolean;
  lowConfidence: boolean;
  title: string;
  /** Resumo determinístico; a Conversa pode redigir por cima, com fallback. */
  summary: string;
  payload: Record<string, unknown>;
  preview: Record<string, unknown>;
  idempotencyKey: string;
  payloadHash: string;
  inputFingerprint: string;
  approvalRoles: ["owner", "admin"];
  expiresAt: string;
  nextStep: MotherProposalNextStep;
}

function factLine(summary: DeterministicGovernanceSummary): string {
  return [
    `${summary.organizations.total} empresas`,
    `${summary.credentials.verified}/${summary.credentials.expected} inteligências verificadas`,
    `${summary.agentGrants.active} concessões ativas`,
    `${summary.proposals.pending} propostas pendentes (${summary.proposals.pendingOlderThan7Days} há mais de 7 dias)`
  ].join(" · ");
}

export interface DecisionFlowContext {
  /** Contexto do despertar: hoje só "mae" habilitado; filho QA entra aqui. */
  contextId: "mae" | "filho_qa" | "filho_operacional";
  organizationSlug: string;
  environment: "production" | "qa" | "sandbox";
  toolName: string;
  capability: string;
  summaryKind: "governance" | "reconciliation";
}

export const MOTHER_DECISION_CONTEXT: DecisionFlowContext = {
  contextId: "mae",
  organizationSlug: "rsbuild",
  environment: "production",
  toolName: MOTHER_DECISION_TOOL,
  capability: MOTHER_DECISION_CAPABILITY,
  summaryKind: "governance"
};

export function buildMotherProposalDraft(input: {
  candidate: JevGovernanceProposal;
  deterministic: DeterministicGovernanceSummary;
  now?: Date;
  context?: DecisionFlowContext;
}): MotherProposalDraft {
  const context = input.context ?? MOTHER_DECISION_CONTEXT;
  const { candidate, deterministic } = input;
  const now = input.now ?? new Date();
  const deterministicAction = deterministicGovernanceAction(deterministic);
  const diverges = deterministicAction !== candidate.action;
  const actionLabel = JEV_GOVERNANCE_ACTION_LABEL[candidate.action];
  const confidencePct = Math.round(candidate.confidence * 100);

  const summaryParts = [
    candidate.lowConfidence
      ? `Confiança baixa (${confidencePct}%) — proposta de revisão criada para você decidir: ${actionLabel.toLowerCase()}.`
      : `Decisão propõe ${actionLabel.toLowerCase()} com ${confidencePct}% de confiança.`,
    `Fato determinístico: ${factLine(deterministic)}.`
  ];
  if (diverges) {
    summaryParts.push(
      `Atenção: pelo fato determinístico, o passo óbvio seria ${JEV_GOVERNANCE_ACTION_LABEL[deterministicAction].toLowerCase()}; a candidata diverge e fica registrada para o seu julgamento.`
    );
  }
  summaryParts.push("Aprovar não executa ação externa; só registra a sua decisão e abre a seção alvo.");

  const payload: Record<string, unknown> = {
    source: "decisao",
    origin: context.contextId === "mae" ? "rubi_mae" : context.contextId,
    context: context.contextId,
    action: candidate.action,
    confidence: candidate.confidence,
    lowConfidence: candidate.lowConfidence,
    priority: candidate.priority,
    governanceRisk: candidate.governanceRisk,
    deterministicAction,
    divergesFromDeterministic: diverges,
    deterministic,
    requiresOperatorApproval: true,
    executes: false
  };
  const preview: Record<string, unknown> = {
    source: "decisao",
    action: candidate.action,
    confidence: candidate.confidence,
    lowConfidence: candidate.lowConfidence,
    priority: candidate.priority,
    governanceRisk: candidate.governanceRisk,
    deterministicAction,
    divergesFromDeterministic: diverges,
    deterministic,
    executes: false
  };

  // Fingerprint = ação + fato determinístico. Confiança/prioridade variam a
  // cada consulta e NÃO entram: mesmo fato, mesma proposta pendente.
  const inputFingerprint = sha256Hex(
    canonicalJson({ tool: context.toolName, context: context.contextId, action: candidate.action, deterministic })
  );

  return {
    toolName: context.toolName,
    capability: context.capability,
    action: candidate.action,
    deterministicAction,
    divergesFromDeterministic: diverges,
    lowConfidence: candidate.lowConfidence,
    title: candidate.lowConfidence
      ? `Revisão (confiança baixa): ${actionLabel}`
      : `Decisão da Rubi Central: ${actionLabel}`,
    summary: summaryParts.join(" "),
    payload,
    preview,
    idempotencyKey: `rubi-${context.contextId}-decisao:${inputFingerprint}`,
    payloadHash: sha256Hex(canonicalJson(payload)),
    inputFingerprint,
    approvalRoles: ["owner", "admin"],
    expiresAt: new Date(now.getTime() + MOTHER_PROPOSAL_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString(),
    nextStep: motherProposalNextStep(candidate.action)
  };
}
