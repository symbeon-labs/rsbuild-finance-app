/**
 * Jev (TypeSafe) como decisor da Rubi — DEPOIS do motor determinístico.
 *
 * Ordem do ritual: o motor determinístico decide o que é fato (contagens da
 * mesa, exatos, sugestões, ambíguos). O Jev recebe só esse resumo anonimizado
 * (contagens, sem nomes, documentos, descrições ou valores) e propõe a
 * próxima ação do operador. Ele nunca executa, nunca baixa, nunca escreve:
 * a saída é uma proposta que o operador aprova ou ignora na mesa.
 *
 * Fail-closed em toda borda: sem chave verificada no cofre da organização,
 * fora do QA, sem capability no grant, erro de rede/HTTP, resposta fora do
 * contrato ou confiança baixa => nenhuma proposta, só o motivo.
 */

export const JEV_MODEL = "jev-1.14.0";
export const JEV_ENDPOINT = "https://api.typesafe.ai/v1/systemone";
export const JEV_MODELS_ENDPOINT = "https://api.typesafe.ai/v1/models";
export const JEV_AGENT_SLUG = "rubi-jev";
/** Abaixo disto a proposta não nasce: incerteza do decisor volta para humano. */
export const JEV_MIN_CONFIDENCE = 0.5;

export interface DeterministicReconciliationSummary {
  month: string;
  titlesConsidered: number;
  movementsAvailable: number;
  exact: number;
  grouped: number;
  partial: number;
  ambiguous: number;
  probable: number;
  transfersSuggested: number;
  transfersAmbiguous: number;
  truncated: boolean;
}

export type JevProposedAction =
  | "conferir_exatos"
  | "revisar_sugestoes"
  | "revisar_ambiguos"
  | "aguardar_operador";

export interface JevProposal {
  action: JevProposedAction;
  confidence: number;
  /** Probabilidade de haver risco de dupla baixa se agir sem conferir. */
  doubleSettlementRisk: number | null;
  priority: number | null;
  requiresOperatorApproval: true;
  executes: false;
}

export type JevDecisionResult =
  | { ok: true; proposal: JevProposal; model: string }
  | {
      ok: false;
      reason:
        | "jev_not_configured"
        | "jev_qa_only"
        | "jev_sem_capability"
        | "jev_unreachable"
        | "jev_rejected"
        | "jev_invalid_response"
        | "jev_low_confidence";
      model: string;
    };

const ACTIONS: Record<JevProposedAction, string> = {
  conferir_exatos:
    "Há matches exatos aguardando conferência do operador na mesa de conciliação.",
  revisar_sugestoes:
    "Há sugestões prováveis/agrupadas/parciais que o operador deve revisar uma a uma.",
  revisar_ambiguos:
    "Há matches ambíguos ou transferências ambíguas que pedem julgamento humano antes de qualquer baixa.",
  aguardar_operador:
    "Nada seguro para propor agora; aguardar o operador ou novos dados."
};

/** State anonimizado: só contagens do motor determinístico. Nada de PII/valor. */
export function buildJevState(summary: DeterministicReconciliationSummary) {
  return {
    contexto: "conciliacao_bancaria_resumo_deterministico",
    mes: summary.month,
    titulos_abertos_considerados: summary.titlesConsidered,
    movimentos_com_saldo_disponivel: summary.movementsAvailable,
    sugestoes: {
      exatas: summary.exact,
      agrupadas: summary.grouped,
      parciais: summary.partial,
      ambiguas: summary.ambiguous,
      provaveis: summary.probable
    },
    transferencias_entre_contas: {
      sugeridas: summary.transfersSuggested,
      ambiguas: summary.transfersAmbiguous
    },
    leitura_truncada: summary.truncated
  };
}

export function buildJevQuestions() {
  return {
    proxima_acao: {
      type: "choice",
      instructions:
        "Dado o resumo determinístico da conciliação, qual é a próxima ação mais segura para propor ao operador humano? Nunca proponha baixar título automaticamente.",
      criteria: ACTIONS
    },
    risco_dupla_baixa: {
      type: "noul",
      instructions:
        "Existe risco relevante de dupla baixa se o operador agir sobre os matches exatos sem conferir se os títulos já estão liquidados no ERP?"
    },
    prioridade: {
      type: "score",
      instructions: "Prioridade operacional desta fila de conciliação.",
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

function asFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Mapeia a resposta do Jev para proposta; fora do contrato => null (fail-closed). */
export function parseJevProposal(payload: unknown): JevProposal | null {
  if (!payload || typeof payload !== "object") return null;
  const answers = (payload as { answers?: Record<string, JevAnswer> }).answers;
  if (!answers || typeof answers !== "object") return null;
  const actionAnswer = answers.proxima_acao;
  const action = actionAnswer?.choice;
  if (typeof action !== "string" || !(action in ACTIONS)) return null;
  const confidence = asFiniteNumber(actionAnswer?.confidence);
  if (confidence === null || confidence < 0 || confidence > 1) return null;
  return {
    action: action as JevProposedAction,
    confidence,
    doubleSettlementRisk: asFiniteNumber(answers.risco_dupla_baixa?.noul),
    priority: asFiniteNumber(answers.prioridade?.score),
    requiresOperatorApproval: true,
    executes: false
  };
}

export async function consultJevAfterDeterministic(input: {
  apiKey: string | null;
  model?: string;
  environment: string | null | undefined;
  capabilities: readonly string[];
  summary: DeterministicReconciliationSummary;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<JevDecisionResult> {
  const model = input.model?.trim() || JEV_MODEL;
  // Governança antes de rede: QA primeiro, capability no grant, chave no cofre.
  if (input.environment !== "qa") return { ok: false, reason: "jev_qa_only", model };
  if (!input.capabilities.includes("reconcile_bank_statement")) {
    return { ok: false, reason: "jev_sem_capability", model };
  }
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
        state: buildJevState(input.summary),
        questions: buildJevQuestions()
      }),
      signal: input.signal
    });
  } catch {
    return { ok: false, reason: "jev_unreachable", model };
  }
  if (!response.ok) return { ok: false, reason: "jev_rejected", model };

  const payload = await response.json().catch(() => null);
  const proposal = parseJevProposal(payload);
  if (!proposal) return { ok: false, reason: "jev_invalid_response", model };
  if (proposal.confidence < JEV_MIN_CONFIDENCE) {
    return { ok: false, reason: "jev_low_confidence", model };
  }
  return { ok: true, proposal, model };
}

/** Teste de conexão barato para o painel: lista modelos, sem decisão. */
export async function testJevConnection(
  apiKey: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: boolean; error?: string }> {
  try {
    const response = await fetchImpl(JEV_MODELS_ENDPOINT, {
      headers: { Authorization: `Bearer ${apiKey}` }
    });
    if (response.ok) return { ok: true };
    return {
      ok: false,
      error: response.status === 401 || response.status === 403 ? "chave_recusada" : `provedor_${response.status}`
    };
  } catch {
    return { ok: false, error: "provedor_inalcancavel" };
  }
}
