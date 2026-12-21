import { isExactMatch, matchMemory, titleComparisonAmount } from "./match-memory";
import type { FinancialRecord } from "./finance";
import type { ReceivableTitle } from "./reconciliation";


/**
 * Jornada provada da conciliação (QA, 2026-12-21) em lógica pura:
 * mesa Pendentes -> filtros (situação/banco) -> exato contra título já
 * liquidado no Omie -> modal Confirmar conferência -> decisão persistida
 * com memória, contadores movem, nenhuma nova baixa.
 * A mesa (use-conciliacao) e o E2E consomem estas funções — uma régua só.
 */
export type MatchSituation = "exact" | "partial" | "none";

export function classifyMatchSituation(
  record: Pick<FinancialRecord, "amount">,
  candidates: ReadonlyArray<{ title: ReceivableTitle }> | undefined
): MatchSituation {
  if (!candidates?.length) return "none";
  return candidates.some((c) => isExactMatch(record.amount, titleComparisonAmount(c.title)))
    ? "exact"
    : "partial";
}

export function filterDeskBySituationAndBank(
  records: FinancialRecord[],
  candidatesByBankId: Map<string, ReadonlyArray<{ title: ReceivableTitle }>>,
  filters: { situation?: MatchSituation | "all"; bankKey?: string },
  bankKeyOf: (record: FinancialRecord) => string
): FinancialRecord[] {
  return records.filter((record) => {
    if (filters.bankKey && filters.bankKey !== "all" && bankKeyOf(record) !== filters.bankKey) return false;
    if (filters.situation && filters.situation !== "all") {
      if (classifyMatchSituation(record, candidatesByBankId.get(record.id)) !== filters.situation) return false;
    }
    return true;
  });
}

export type ExactConferenceDecision = {
  recordId: string;
  decisionType: "manual_match";
  counterpartLabel: string;
  justification: string;
  evidenceId: string;
  evidenceType: "payable_title" | "receivable_title";
  /** Conferência nunca gera baixa: o título já está liquidado no Omie. */
  createsSettlement: false;
};

/** Monta a decisão do modal; bloqueia divergente e título não liquidado. */
export function buildExactConferenceDecision(
  bankRecord: FinancialRecord,
  title: ReceivableTitle
): ExactConferenceDecision {
  if (title.status !== "baixado") {
    throw new Error("Conferência exata só para título já liquidado no Omie.");
  }
  if (!isExactMatch(bankRecord.amount, titleComparisonAmount(title))) {
    throw new Error("Valor divergente: conferência exata bloqueada; revise como parcial.");
  }
  return {
    recordId: bankRecord.id,
    decisionType: "manual_match",
    counterpartLabel: title.customerName,
    justification: `${matchMemory(bankRecord, title)} · Título já liquidado no Omie; conferência confirmada sem nova baixa.`,
    evidenceId: title.id,
    evidenceType: title.category === "payable" ? "payable_title" : "receivable_title",
    createsSettlement: false,
  };
}

/** Contadores da mesa antes/depois de decisões persistidas. */
export function deskCounters(records: FinancialRecord[], decidedRecordIds: Set<string>) {
  const pending = records.filter((r) => r.status === "pendente" && !decidedRecordIds.has(r.id));
  const decided = records.filter((r) => decidedRecordIds.has(r.id));
  return {
    pendingCount: pending.length,
    pendingAmount: pending.reduce((sum, r) => sum + Math.abs(r.amount), 0),
    decidedCount: decided.length,
    decidedAmount: decided.reduce((sum, r) => sum + Math.abs(r.amount), 0),
  };
}
