import { isAggregateMovement } from "./reconciliation-rule";
import { isExactMatch, titleComparisonAmount } from "./match-memory";
import type { FinancialRecord } from "./finance";
import type { ReceivableTitle } from "./reconciliation";

/**
 * Lote de matches da mesa: selecionar por tipo, prévia com totais e
 * exceções, confirmação única governada. Conferência de título já
 * liquidado nunca vira baixa; sugestão parcial é divergente e exige
 * alçada executiva na confirmação. Nada aqui executa — só planeja.
 */
export type BatchMatchKind = "conferir" | "baixar" | "sugestao";

export const BATCH_MATCH_KIND_LABELS: Record<BatchMatchKind, string> = {
  conferir: "Exato · conferir",
  baixar: "Pronto · baixar",
  sugestao: "Sugestão · parcial"
};

export type BatchMatchCandidate = {
  title: ReceivableTitle;
  confidence: string;
  amountDifference: number;
};

export type BatchMatchItem = {
  record: FinancialRecord;
  title: ReceivableTitle;
  kind: BatchMatchKind;
  amount: number;
  amountDifference: number;
};

export type BatchMatchException = {
  recordId: string;
  reason: string;
};

export type BatchMatchPlan = {
  kind: BatchMatchKind;
  items: BatchMatchItem[];
  exceptions: BatchMatchException[];
  totalAmount: number;
};

function classify(record: FinancialRecord, candidates: BatchMatchCandidate[]): BatchMatchKind | null {
  if (candidates.length !== 1) return null;
  const [candidate] = candidates;
  if (candidate.title.status === "cancelado") return null;
  const exact = candidate.confidence === "exato"
    && isExactMatch(record.amount, titleComparisonAmount(candidate.title));
  if (exact) return candidate.title.status === "baixado" ? "conferir" : "baixar";
  // Sugestão: candidato único aproximado contra título em aberto.
  // Liquidado divergente não é sugestão de baixa nem conferência.
  if (candidate.title.status === "baixado") return null;
  return "sugestao";
}

export function buildBatchMatchPlan(
  kind: BatchMatchKind,
  records: readonly FinancialRecord[],
  candidatesByBankId: Map<string, readonly BatchMatchCandidate[]>
): BatchMatchPlan {
  const items: BatchMatchItem[] = [];
  const exceptions: BatchMatchException[] = [];
  const usedTitleIds = new Set<string>();

  for (const record of records) {
    if (isAggregateMovement(record.description)) continue;
    const candidates = [...(candidatesByBankId.get(record.id) ?? [])];
    if (!candidates.length) continue;
    const recordKind = classify(record, candidates);
    if (recordKind !== kind) {
      if (candidates.length > 1 && candidates.some((c) => classify(record, [c]) === kind)) {
        exceptions.push({ recordId: record.id, reason: "Mais de um título candidato — revise individualmente." });
      }
      continue;
    }
    const title = candidates[0].title;
    if (usedTitleIds.has(title.id)) {
      exceptions.push({ recordId: record.id, reason: `Título ${title.documentNumber || title.customerName} já está no lote por outro movimento.` });
      continue;
    }
    usedTitleIds.add(title.id);
    items.push({
      record,
      title,
      kind,
      amount: Math.abs(record.amount),
      amountDifference: candidates[0].amountDifference
    });
  }

  return {
    kind,
    items,
    exceptions,
    totalAmount: items.reduce((sum, item) => sum + item.amount, 0)
  };
}

export type BatchMatchResult = {
  recordId: string;
  titleId: string;
  ok: boolean;
  error?: string;
};

/** Executa item a item: um erro não trava o lote inteiro. */
export async function runBatchMatchPlan(
  plan: BatchMatchPlan,
  executor: (item: BatchMatchItem) => Promise<void>
): Promise<BatchMatchResult[]> {
  const results: BatchMatchResult[] = [];
  for (const item of plan.items) {
    try {
      await executor(item);
      results.push({ recordId: item.record.id, titleId: item.title.id, ok: true });
    } catch (error) {
      results.push({
        recordId: item.record.id,
        titleId: item.title.id,
        ok: false,
        error: error instanceof Error ? error.message : "Falha ao confirmar o item."
      });
    }
  }
  return results;
}

export function batchMatchSummary(plan: BatchMatchPlan, results: BatchMatchResult[]): string {
  const ok = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok);
  const verb = plan.kind === "conferir" ? "conferência(s) registrada(s), sem nova baixa" : "baixa(s) confirmada(s)";
  const base = `${ok} de ${results.length} ${verb}.`;
  if (!failed.length) return base;
  return `${base} ${failed.length} falha(s): ${failed.slice(0, 3).map((f) => f.error).join("; ")}`;
}
