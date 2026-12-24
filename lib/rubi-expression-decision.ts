import type { RubiExpression } from "./assistant-motion";

/**
 * Decisão (Jev) × expressão da Rubi — agente operacional contextual.
 *
 * Ordem inviolável: fato determinístico primeiro, Decisão propõe depois.
 * A Decisão pode propor o estado/expressão a partir do contexto real,
 * com confiança registrada; ela nunca executa e a expressão nunca finge
 * execução, conclusão ou aprendizado que o fato não sustenta.
 * Cliente vê só a função "Decisão" — provedor/modelo nunca aparece.
 * Aprendizado vira registro para a Memória Viva; virar regra exige
 * revisão humana.
 */

export const EXPRESSION_DECISION_MIN_CONFIDENCE = 0.6;

/** Expressões que só o fato pode afirmar — Decisão não as inventa. */
const FACT_ONLY: ReadonlySet<RubiExpression> = new Set([
  "concluido",
  "erro",
  "aprendendo",
  "sincronizando"
]);

/** Fatos que têm precedência absoluta sobre qualquer proposta. */
const FACT_PRECEDENCE: ReadonlySet<RubiExpression> = new Set([
  "alerta",
  "erro",
  "aprendendo",
  "sincronizando",
  "aguardando"
]);

export interface ExpressionDecisionProposal {
  /** Expressão proposta pela Decisão a partir do contexto real. */
  expression: RubiExpression;
  confidence: number;
  /** Motivo curto, sem provedor/modelo, para auditoria/Memória Viva. */
  reason: string;
}

export interface ExpressionDecisionResult {
  expression: RubiExpression;
  source: "fato" | "decisao";
  confidence: number | null;
  /** Registro para Memória Viva/auditoria; aprendizado ≠ regra. */
  memoryRecord: {
    category: "raciocinio";
    title: string;
    fact: RubiExpression;
    proposal: RubiExpression | null;
    confidence: number | null;
    outcome: RubiExpression;
    source: "fato" | "decisao";
    executes: false;
    rulePromotion: "revisao_humana_obrigatoria";
  };
}

export function resolveExpressionWithDecision(input: {
  /** Expressão do motor determinístico/fatos reais. */
  deterministic: RubiExpression;
  proposal?: ExpressionDecisionProposal | null;
}): ExpressionDecisionResult {
  const { deterministic, proposal } = input;
  const valid =
    proposal != null &&
    Number.isFinite(proposal.confidence) &&
    proposal.confidence >= EXPRESSION_DECISION_MIN_CONFIDENCE &&
    proposal.confidence <= 1 &&
    !FACT_ONLY.has(proposal.expression) &&
    !FACT_PRECEDENCE.has(deterministic);

  const expression = valid ? proposal.expression : deterministic;
  const source = valid ? "decisao" : "fato";
  return {
    expression,
    source,
    confidence: proposal && Number.isFinite(proposal.confidence) ? proposal.confidence : null,
    memoryRecord: {
      category: "raciocinio",
      title:
        source === "decisao"
          ? "Decisão propôs expressão a partir do contexto"
          : "Expressão definida pelo fato determinístico",
      fact: deterministic,
      proposal: proposal?.expression ?? null,
      confidence: proposal && Number.isFinite(proposal.confidence) ? proposal.confidence : null,
      outcome: expression,
      source,
      executes: false,
      rulePromotion: "revisao_humana_obrigatoria"
    }
  };
}

/** Ação proposta pela Decisão → expressão contextual correspondente. */
export function expressionForDecisionAction(action: string | null | undefined): RubiExpression | null {
  switch (action) {
    case "revisar_propostas_pendentes":
    case "conferir_exatos":
    case "revisar_sugestoes":
      return "propondo";
    case "revisar_ambiguos":
      return "alerta";
    case "aguardar_operador":
      return "aguardando";
    default:
      return null;
  }
}
