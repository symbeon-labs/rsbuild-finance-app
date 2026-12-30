import { isPendingMovement } from "./reconciliation-rule";

export type IndicatorRecord = { status?: string };
export type IndicatorTitle = { status?: string };
export function reconciliationIndicators(records: IndicatorRecord[], titles: IndicatorTitle[], readyCount = 0) {
  return {
    pendingCount: records.filter(r => r.status === "pendente" && isPendingMovement(r)).length,
    movementsCount: records.length,
    titlesOpenCount: titles.filter(t => t.status !== "baixado" && t.status !== "cancelado").length,
    titlesRegistryCount: titles.length,
    readyCount,
  };
}
export function showingLabel(shown: number, total: number) { return `Mostrando ${shown} de ${total}`; }
