/**
 * Jev de governança da Rubi mãe — separado do Jev de conciliação QA.
 *
 * O servidor primeiro calcula contagens determinísticas e anonimizadas da
 * governança (organizações por ambiente, atribuições, credenciais, grants,
 * propostas e eventos recentes). O Jev recebe somente essas contagens e
 * propõe a próxima revisão humana. Ele nunca executa, nunca concede acesso,
 * nunca cadastra credencial e nunca decide proposta.
 *
 * Fail-closed nas bordas de governança/rede/contrato. Confiança baixa NÃO é
 * beco sem saída: a candidata válida segue para o fluxo como proposta de
 * revisão humana marcada com incerteza, para a pessoa decidir.
 */

import { JEV_ENDPOINT, JEV_MIN_CONFIDENCE, JEV_MODEL } from "./jev-decisor";

export const RUBI_MOTHER_GOVERNANCE_CAPABILITIES = [
  "generate_executive_memo",
  "ler_acessos_auditoria"
] as const;

export interface DeterministicGovernanceSummary {
  organizations: {
    total: number;
    production: number;
    qa: number;
    sandbox: number;
  };
  intelligenceAssignments: {
    active: number;
    expiringWithin30Days: number;
    expiredButActive: number;
  };
  credentials: {
    expected: number;
    verified: number;
    missingOrUnverified: number;
  };
  agentGrants: {
    active: number;
    expiringWithin30Days: number;
    expiredButActive: number;
    withoutExpiry: number;
  };
  proposals: {
    pending: number;
    pendingOlderThan7Days: number;
  };
  recentGovernanceAuditEvents7Days: number;
}

export type JevGovernanceAction =
  | "revisar_concessoes"
  | "revisar_propostas_pendentes"
  | "completar_credenciais"
  | "aguardar";

export interface JevGovernanceProposal {
  action: JevGovernanceAction;
  confidence: number;
  lowConfidence: boolean;
  governanceRisk: number | null;
  priority: number | null;
  requiresOperatorApproval: true;
  executes: false;
}

export type JevGovernanceDecisionResult =
  | { ok: true; proposal: JevGovernanceProposal; model: string }
  | {
      ok: false;
      reason:
        | "jev_mother_only"
        | "jev_sem_grant"
        | "jev_sem_atribuicao"
        | "jev_not_configured"
        | "jev_unreachable"
        | "jev_rejected"
        | "jev_invalid_response";
      model: string;
    };

export interface JevGovernanceGate {
  organizationSlug: string | null | undefined;
  environment: string | null | undefined;
  grant: {
    status: string | null | undefined;
    accessMode: string | null | undefined;
    entitledEnvironments: readonly string[] | null | undefined;
    capabilities: readonly string[] | null | undefined;
    expiresAt: string | null | undefined;
  } | null;
  assignment: {
    status: string | null | undefined;
    accessMode: string | null | undefined;
    environments: readonly string[] | null | undefined;
    expiresAt: string | null | undefined;
  } | null;
  credentialVerified: boolean;
  now?: Date;
}

const ACTIONS: Record<JevGovernanceAction, string> = {
  revisar_concessoes:
    "Há concessões ou atribuições vencidas, vencendo ou em quantidade que pede revisão humana da governança.",
  revisar_propostas_pendentes:
    "Há propostas aguardando decisão humana, especialmente antigas, que devem ser revisadas antes de novas ações.",
  completar_credenciais:
    "Há atribuições ativas sem credencial verificada correspondente; completar o cadastro seguro no painel.",
  aguardar:
    "Nada urgente nas contagens de governança; aguardar novos eventos ou a próxima revisão programada."
};

function isFutureOrNull(value: string | null | undefined, now: Date): boolean {
  if (!value) return true;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && parsed > now.getTime();
}

/** Gate puro da mãe: qualquer divergência fecha antes de rede. */
export function evaluateJevGovernanceGate(
  gate: JevGovernanceGate
): Extract<JevGovernanceDecisionResult, { ok: false }>["reason"] | null {
  const now = gate.now ?? new Date();
  if (gate.organizationSlug !== "rsbuild" || gate.environment !== "production") {
    return "jev_mother_only";
  }

  const grant = gate.grant;
  const capabilities = grant?.capabilities ?? [];
  if (
    !grant ||
    grant.status !== "active" ||
    grant.accessMode !== "contractual" ||
    grant.entitledEnvironments?.length !== 1 ||
    !grant.entitledEnvironments.includes("production") ||
    !isFutureOrNull(grant.expiresAt, now) ||
    capabilities.length !== RUBI_MOTHER_GOVERNANCE_CAPABILITIES.length ||
    !RUBI_MOTHER_GOVERNANCE_CAPABILITIES.every((capability) => capabilities.includes(capability))
  ) {
    return "jev_sem_grant";
  }

  const assignment = gate.assignment;
  if (
    !assignment ||
    assignment.status !== "active" ||
    assignment.accessMode !== "contractual" ||
    assignment.environments?.length !== 1 ||
    !assignment.environments.includes("production") ||
    !isFutureOrNull(assignment.expiresAt, now)
  ) {
    return "jev_sem_atribuicao";
  }

  if (!gate.credentialVerified) return "jev_not_configured";
  return null;
}

/** State anonimizado: somente contagens determinísticas de governança. */
export function buildJevGovernanceState(summary: DeterministicGovernanceSummary) {
  return {
    contexto: "governanca_agentes_resumo_deterministico",
    organizacoes_por_ambiente: {
      total: summary.organizations.total,
      producao: summary.organizations.production,
      qa: summary.organizations.qa,
      sandbox: summary.organizations.sandbox
    },
    atribuicoes_inteligencia: {
      ativas: summary.intelligenceAssignments.active,
      vencendo_em_30_dias: summary.intelligenceAssignments.expiringWithin30Days,
      vencidas_mas_ativas: summary.intelligenceAssignments.expiredButActive
    },
    credenciais: {
      esperadas: summary.credentials.expected,
      verificadas: summary.credentials.verified,
      ausentes_ou_nao_verificadas: summary.credentials.missingOrUnverified
    },
    concessoes_agentes: {
      ativas: summary.agentGrants.active,
      vencendo_em_30_dias: summary.agentGrants.expiringWithin30Days,
      vencidas_mas_ativas: summary.agentGrants.expiredButActive,
      sem_validade: summary.agentGrants.withoutExpiry
    },
    propostas: {
      pendentes: summary.proposals.pending,
      pendentes_ha_mais_de_7_dias: summary.proposals.pendingOlderThan7Days
    },
    eventos_auditoria_governanca_7_dias: summary.recentGovernanceAuditEvents7Days
  };
}

export function buildJevGovernanceQuestions() {
  return {
    proxima_acao: {
      type: "choice",
      instructions:
        "Dado somente o resumo determinístico de contagens da governança de agentes, qual é a próxima revisão humana mais importante? Nunca proponha executar, conceder acesso, cadastrar credencial ou decidir proposta automaticamente.",
      criteria: ACTIONS
    },
    risco_governanca: {
      type: "noul",
      instructions:
        "Existe risco relevante de governança se nenhuma revisão humana for feita agora, considerando concessões vencidas/vencendo, credenciais ausentes e propostas pendentes antigas?"
    },
    prioridade: {
      type: "score",
      instructions: "Prioridade da revisão de governança proposta.",
      criteria: ["baixa", "normal", "alta", "urgente"]
    }
  };
}

interface JevAnswer {
  choice?: unknown;
  confidence?: unknown;
  noul?: unknown;
  score?: unknown;
}

function asBoundedNumber(value: unknown, min: number, max: number): number | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    return undefined;
  }
  return value;
}

/** Mapeia a resposta para proposta; fora do contrato => null (fail-closed). */
export function parseJevGovernanceProposal(payload: unknown): JevGovernanceProposal | null {
  if (!payload || typeof payload !== "object") return null;
  const answers = (payload as { answers?: Record<string, JevAnswer> }).answers;
  if (!answers || typeof answers !== "object") return null;

  const action = answers.proxima_acao?.choice;
  if (typeof action !== "string" || !(action in ACTIONS)) return null;

  const confidence = asBoundedNumber(answers.proxima_acao?.confidence, 0, 1);
  if (confidence === null || confidence === undefined) return null;

  const governanceRisk = asBoundedNumber(answers.risco_governanca?.noul, 0, 1);
  if (governanceRisk === undefined) return null;

  const priority = asBoundedNumber(answers.prioridade?.score, 0, 3);
  if (priority === undefined) return null;

  return {
    action: action as JevGovernanceAction,
    confidence,
    lowConfidence: confidence < JEV_MIN_CONFIDENCE,
    governanceRisk,
    priority,
    requiresOperatorApproval: true,
    executes: false
  };
}

/** Ação óbvia pelo fato determinístico, para confrontar com a candidata. */
export function deterministicGovernanceAction(
  summary: DeterministicGovernanceSummary
): JevGovernanceAction {
  if (summary.credentials.missingOrUnverified > 0) return "completar_credenciais";
  if (
    summary.agentGrants.expiredButActive > 0 ||
    summary.intelligenceAssignments.expiredButActive > 0 ||
    summary.agentGrants.withoutExpiry > 0 ||
    summary.agentGrants.expiringWithin30Days > 0 ||
    summary.intelligenceAssignments.expiringWithin30Days > 0
  ) {
    return "revisar_concessoes";
  }
  if (summary.proposals.pending > 0) return "revisar_propostas_pendentes";
  return "aguardar";
}

export const JEV_GOVERNANCE_ACTION_LABEL: Record<JevGovernanceAction, string> = {
  revisar_concessoes: "Revisar concessões",
  revisar_propostas_pendentes: "Revisar propostas pendentes",
  completar_credenciais: "Completar credenciais",
  aguardar: "Aguardar"
};

export async function consultJevGovernance(input: {
  apiKey: string | null;
  model?: string;
  gate: JevGovernanceGate;
  summary: DeterministicGovernanceSummary;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<JevGovernanceDecisionResult> {
  const model = input.model?.trim() || JEV_MODEL;

  const gateReason = evaluateJevGovernanceGate(input.gate);
  if (gateReason) return { ok: false, reason: gateReason, model };
  if (!input.apiKey?.trim()) return { ok: false, reason: "jev_not_configured", model };

  const fetchImpl = input.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(JEV_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${input.apiKey.trim()}`
      },
      body: JSON.stringify({
        model,
        state: buildJevGovernanceState(input.summary),
        questions: buildJevGovernanceQuestions()
      }),
      signal: input.signal
    });
  } catch {
    return { ok: false, reason: "jev_unreachable", model };
  }
  if (!response.ok) return { ok: false, reason: "jev_rejected", model };

  const payload = await response.json().catch(() => null);
  const proposal = parseJevGovernanceProposal(payload);
  if (!proposal) return { ok: false, reason: "jev_invalid_response", model };
  // Confiança baixa continua candidata válida: quem decide é a pessoa, na
  // proposta aprovável — não um beco sem saída na tela.
  return { ok: true, proposal, model };
}
