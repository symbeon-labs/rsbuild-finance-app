/**
 * Fonte única da categoria de movimentação.
 *
 * A base grava "Não classificado" quando o extrato não traz categoria; telas
 * que contavam só categoria vazia diziam "0 sem categoria" enquanto a
 * composição mostrava tudo "Não classificado" (divergência Operação ×
 * Resultado da Torre, 29/12/2026). Vazio, "Não classificado" e o rótulo
 * antigo "Sem categoria" são o mesmo estado: não classificado.
 */
export const UNCATEGORIZED_LABEL = "Não classificado";

const UNCATEGORIZED_ALIASES = new Set([
  "",
  "não classificado",
  "nao classificado",
  "sem categoria"
]);

export function isUncategorizedCategory(category?: string | null): boolean {
  const normalized = (category ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("pt-BR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  return UNCATEGORIZED_ALIASES.has(normalized) || normalized === "nao classificado";
}

export function categoryLabel(category?: string | null): string {
  return isUncategorizedCategory(category) ? UNCATEGORIZED_LABEL : category!.trim();
}

export function countUncategorized(
  records: Array<{ category?: string | null }>
): number {
  return records.filter((record) => isUncategorizedCategory(record.category)).length;
}
