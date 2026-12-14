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
