import type { FinancialRecord } from "./finance";
import { categoryLabel } from "./category-label";

export type RecentPeriod = "todos" | "mes-atual" | "ultimos-30";
export type RecentDirection = "todas" | "entrada" | "saída";

export interface RecentMovementFilters {
  period: RecentPeriod;
  direction: RecentDirection;
  category: string;
  search: string;
}

export const DEFAULT_RECENT_FILTERS: RecentMovementFilters = {
  period: "todos",
  direction: "todas",
  category: "",
  search: ""
};

function normalize(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

export function recentCategories(records: FinancialRecord[]): string[] {
  return [...new Set(records.map((r) => categoryLabel(r.category)))].sort((a, b) =>
    a.localeCompare(b, "pt-BR")
  );
}

/** Recorte das movimentações recentes: filtro, ordenação data desc e totais do mesmo recorte. */
export function filterRecentMovements(
  records: FinancialRecord[],
  filters: RecentMovementFilters,
  referenceDate = new Date()
): { rows: FinancialRecord[]; incoming: number; outgoing: number; balance: number } {
  const search = normalize(filters.search);
  const monthPrefix = `${referenceDate.getFullYear()}-${String(referenceDate.getMonth() + 1).padStart(2, "0")}`;
  const cutoff = new Date(referenceDate);
  cutoff.setDate(cutoff.getDate() - 29);
  const cutoffKey = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, "0")}-${String(cutoff.getDate()).padStart(2, "0")}`;

  const rows = records
    .filter((record) => {
      if (filters.period === "mes-atual" && !record.date.startsWith(monthPrefix)) return false;
      if (filters.period === "ultimos-30" && record.date.slice(0, 10) < cutoffKey) return false;
      if (filters.direction !== "todas" && record.direction !== filters.direction) return false;
      if (filters.category && categoryLabel(record.category) !== filters.category) return false;
      if (search) {
        const haystack = normalize(
          [record.description, record.category, record.bankName, record.source, record.accountLabel]
            .filter(Boolean)
            .join(" ")
        );
        if (!haystack.includes(search)) return false;
      }
      return true;
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  let incoming = 0;
  let outgoing = 0;
  for (const record of rows) {
    if (record.direction === "entrada") incoming += Math.abs(record.amount);
    else outgoing += Math.abs(record.amount);
  }
  return { rows, incoming, outgoing, balance: incoming - outgoing };
}

export function hasActiveRecentFilters(filters: RecentMovementFilters): boolean {
  return (
    filters.period !== DEFAULT_RECENT_FILTERS.period ||
    filters.direction !== DEFAULT_RECENT_FILTERS.direction ||
    filters.category !== "" ||
    filters.search.trim() !== ""
  );
}

/** Rodapé da tabela recente: exibidas × recorte filtrado inteiro, nunca só a fatia. */
export function recentRangeLabel(shown: number, totalInCut: number): string {
  if (totalInCut === 0) return "0 registros";
  const visible = Math.min(shown, totalInCut);
  return visible < totalInCut
    ? `1–${visible} de ${totalInCut} no recorte`
    : `1–${visible} de ${totalInCut}`;
}
