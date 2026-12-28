export type BatchReconciliationResolution = {
  status: "idle" | "waiting" | "ready";
  pendingIds: string[];
  receivedCount: number;
  skippedCount: number;
  feedback: string;
};

export function uniqueBatchIds(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const id of ids) {
    if (typeof id !== "string" || !id || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}

/** Mantém a seleção que existe no ledger da organização, inclusive fora do período ativo. */
export function batchSelectionIds(selectedIds: readonly string[], ledgerIds: readonly string[]): string[] {
  const ledger = new Set(ledgerIds);
  return uniqueBatchIds(selectedIds).filter((id) => ledger.has(id));
}

export function resolveBatchReconciliationSelection(input: {
  selectedIds: readonly string[];
  unmatchedIds: readonly string[];
  isLedgerLoading: boolean;
}): BatchReconciliationResolution {
  const selectedIds = uniqueBatchIds(input.selectedIds);
  if (!selectedIds.length) {
    return { status: "idle", pendingIds: [], receivedCount: 0, skippedCount: 0, feedback: "" };
  }
  if (input.isLedgerLoading) {
    return {
      status: "waiting",
      pendingIds: [],
      receivedCount: selectedIds.length,
      skippedCount: 0,
      feedback: ""
    };
  }

  const unmatched = new Set(input.unmatchedIds);
  const pendingIds = selectedIds.filter((id) => unmatched.has(id));
  const skippedCount = selectedIds.length - pendingIds.length;
  const feedback = pendingIds.length
    ? `${pendingIds.length} de ${selectedIds.length} movimentação(ões) selecionada(s) aguardam conciliação.${skippedCount ? ` ${skippedCount} já possuem correspondência automática ou não estão mais pendentes.` : ""}`
    : `Nenhuma das ${selectedIds.length} movimentação(ões) selecionadas está pendente nesta visão. Verifique filtros, período ou correspondências automáticas.`;

  return {
    status: "ready",
    pendingIds,
    receivedCount: selectedIds.length,
    skippedCount,
    feedback
  };
}

/** Returns the pending queue entries visible in the main list. Deselecting
 * the active row restores all still-pending queue entries. */
export function visibleBatchUnmatchedIds(
  batchQueue: readonly string[],
  selectedId: string | null,
  unmatchedIds: readonly string[]
): string[] {
  const pending = batchSelectionIds(batchQueue, unmatchedIds);
  return selectedId ? pending.filter((id) => id === selectedId) : pending;
}

export const BATCH_TABLE_PAGE_SIZE = 100;
export const BATCH_RECONCILIATION_ANCHOR_ID = "mesa-conciliacao";

export type BatchOpenPlan =
  | { status: "open"; ids: string[]; targetSection: "conciliacao"; anchorId: string; feedback: string }
  | { status: "blocked"; ids: string[]; feedback: string };

/**
 * Decide o clique em "Abrir conciliação" sem botão morto: ou abre a mesa
 * Conciliar com a seleção preservada e âncora para rolar até ela, ou bloqueia
 * com o motivo visível para o operador.
 */
export function planBatchOpen(input: {
  selectedIds: readonly string[];
  ledgerIds: readonly string[];
  canOpenReconciliation: boolean;
}): BatchOpenPlan {
  const ids = batchSelectionIds(input.selectedIds, input.ledgerIds);
  if (!input.canOpenReconciliation) {
    return {
      status: "blocked",
      ids,
      feedback: "O módulo de conciliação não está liberado neste workspace. Peça a liberação para abrir a mesa."
    };
  }
  if (!ids.length) {
    return {
      status: "blocked",
      ids,
      feedback: "Selecione ao menos uma movimentação pendente para abrir a conciliação."
    };
  }
  return {
    status: "open",
    ids,
    targetSection: "conciliacao",
    anchorId: BATCH_RECONCILIATION_ANCHOR_ID,
    feedback: `Abrindo a mesa Conciliar com ${ids.length} movimentação(ões) selecionada(s)…`
  };
}

/** Página visível da tabela do lote: nunca renderizar milhares de linhas de uma vez. */
export function visibleBatchRows<T>(rows: readonly T[], visibleLimit: number): T[] {
  const limit = Number.isFinite(visibleLimit) && visibleLimit > 0
    ? Math.floor(visibleLimit)
    : BATCH_TABLE_PAGE_SIZE;
  return rows.slice(0, limit);
}

export function batchQueueProgress(
  batchQueue: readonly string[],
  unmatchedIds: readonly string[],
  suggestedIds: readonly string[]
): { pendingCount: number; suggestedCount: number } {
  const pending = batchSelectionIds(batchQueue, unmatchedIds);
  const suggested = new Set(suggestedIds);
  return {
    pendingCount: pending.length,
    suggestedCount: pending.filter((id) => suggested.has(id)).length
  };
}

/** Escopo do preparador: seleção dentro do recorte filtrado; sem seleção, o recorte inteiro. */
export function batchScopeRecords<T extends { id: string }>(filtered: readonly T[], selectedIds: readonly string[]): T[] {
  if (!selectedIds.length) return [...filtered];
  const selected = new Set(selectedIds);
  return filtered.filter((record) => selected.has(record.id));
}

export function toggleBatchSelection(selectedIds: readonly string[], id: string, checked: boolean): string[] {
  return checked ? uniqueBatchIds([...selectedIds, id]) : selectedIds.filter((item) => item !== id);
}

/** Selecionar visíveis = todas as filtradas (não só a página renderizada). */
export function selectAllFiltered(selectedIds: readonly string[], filteredIds: readonly string[]): string[] {
  return uniqueBatchIds([...selectedIds, ...filteredIds]);
}

/** Seleção real dentro do recorte: interseção, nunca o escopo do lote.
 * Sem seleção o lote cobre o recorte inteiro, mas isso não é "selecionada" —
 * confundir os dois fazia o cabeçalho dizer 0 e o texto dizer 18. */
export function selectedInScopeCount<T extends { id: string }>(filtered: readonly T[], selectedIds: readonly string[]): number {
  const selected = new Set(uniqueBatchIds(selectedIds));
  return filtered.filter((record) => selected.has(record.id)).length;
}

const saneCount = (value: number) => Math.max(0, Math.round(Number.isFinite(value) ? value : 0));

export function batchFlowCounters(input: { period: number; pending: number; filtered: number; selectedInScope: number; selectedTotal: number }) {
  const filtered = saneCount(input.filtered);
  const selectedTotal = saneCount(input.selectedTotal);
  // Invariante da seleção real: dentro do recorte nunca passa do total
  // selecionado nem das filtradas. Entrada incoerente é corrigida aqui,
  // na fonte única, em vez de vazar para cabeçalho e texto divergirem.
  const selectedInScope = Math.min(filtered, selectedTotal, saneCount(input.selectedInScope));
  return {
    period: saneCount(input.period),
    pending: saneCount(input.pending),
    filtered,
    selectedInScope,
    selectedTotal,
    scope: selectedTotal > 0 ? selectedInScope : filtered
  };
}

/** Texto da seleção sem contradição: recorte, filtradas e fora do recorte. */
export function selectionScopeText(input: { filtered: number; selectedInScope: number; selectedTotal: number }): string {
  const filtered = saneCount(input.filtered);
  const total = saneCount(input.selectedTotal);
  const inScope = Math.min(filtered, total, saneCount(input.selectedInScope));
  const outside = total - inScope;
  const base = `${inScope} selecionada(s) neste recorte, de ${filtered} filtrada(s)`;
  return outside > 0 ? `${base} · ${outside} fora do recorte não entra(m) no lote` : base;
}
