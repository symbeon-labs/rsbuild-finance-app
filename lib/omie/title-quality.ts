/**
 * Qualidade do enriquecimento Omie (lote 5 da auditoria 2026-12-28).
 *
 * Regra: placeholder/código cru nunca é nome final, categoria ausente é
 * null sinalizado (nunca o lado "payable"/"receivable" inventado) e lixo
 * numérico é null (nunca 0 fingindo valor). O banco impõe a mesma regra por
 * trigger em payable_titles/receivable_titles (migration lote 5), então vale
 * mesmo para o mapper atual; este módulo é a mesma régua em código para
 * gate/sinalização e para o mapper quando o lote 3 mergear.
 */
import { isRawOmieCode, type SyncedTitleRow } from "./title-sync";

/** Placeholder de contraparte não resolvida: "Omie" ou "Omie <código>". */
export function isCounterpartyPlaceholder(value: string | null | undefined): boolean {
  return !!value && /^Omie( \d+)?$/.test(value.trim());
}

/** Categoria inventada a partir do lado do título, sem origem na Omie. */
export function isInventedCategory(value: string | null | undefined): boolean {
  const v = (value ?? "").trim().toLowerCase();
  return v === "payable" || v === "receivable";
}

/**
 * Número Omie válido ou null. Lixo ("abc", "", null, NaN, objeto) é null —
 * nunca 0, porque 0 é um valor financeiro afirmado sem fonte.
 */
export function omieNumberOrNull(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const trimmed = value.trim().replace(/\./g, "").replace(",", ".");
    if (!/^-?\d+(\.\d+)?$/.test(trimmed)) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function omieMinorOrNull(value: unknown): number | null {
  const n = omieNumberOrNull(value);
  return n == null ? null : Math.round(n * 100);
}

export type SanitizedTitleQuality = {
  /** Nome final ou null (placeholder/código cru não persiste como nome). */
  counterpartyName: string | null;
  /** Categoria nomeada ou null (ausente/inventada/crua sinaliza, não inventa). */
  category: string | null;
  /** Conta nomeada ou null (código cru fica só em bank_account_code). */
  bankAccount: string | null;
  issues: string[];
};

export function sanitizeTitleQuality(row: Pick<
  SyncedTitleRow,
  "counterparty_name" | "counterparty_legal_name" | "category" | "bank_account"
>): SanitizedTitleQuality {
  const issues: string[] = [];
  let counterpartyName: string | null = row.counterparty_name?.trim() || null;
  if (counterpartyName && (isCounterpartyPlaceholder(counterpartyName) || isRawOmieCode(counterpartyName))) {
    // Razão social resolvida é nome real; sem ela, null sinalizado.
    counterpartyName = row.counterparty_legal_name?.trim() || null;
    issues.push("counterparty_name_unresolved");
  }
  let category: string | null = row.category?.trim() || null;
  if (category && (isInventedCategory(category) || isRawOmieCode(category))) {
    category = null;
    issues.push("category_unresolved");
  }
  let bankAccount: string | null = row.bank_account?.trim() || null;
  if (bankAccount && isRawOmieCode(bankAccount)) {
    bankAccount = null;
    issues.push("bank_account_unresolved");
  }
  return { counterpartyName, category, bankAccount, issues };
}
