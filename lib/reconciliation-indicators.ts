import { pendingRecordIds, type ReconciledRecord } from "./reconciled-counter";

export type IndicatorRecord = Partial<ReconciledRecord> & { status?: string };
export type IndicatorTitle = { status?: string };
export function reconciliationIndicators(records: IndicatorRecord[], titles: IndicatorTitle[], readyCount = 0) {
  const normalized = records.map((r, i) => ({ id: r.id ?? String(i), description: r.description ?? "", amount: r.amount ?? 0, direction: r.direction ?? "", date: r.date ?? "", status: r.status, category: r.category }));
  return {
    pendingCount: pendingRecordIds(normalized).size,
    movementsCount: records.length,
    titlesOpenCount: titles.filter(t => t.status !== "baixado" && t.status !== "cancelado").length,
    titlesRegistryCount: titles.length,
    readyCount,
  };
}
export function showingLabel(shown: number, total: number) { return `Mostrando ${shown} de ${total}`; }
