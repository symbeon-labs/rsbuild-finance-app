import { PRODUCTS_NO_FAMILY } from "./omie-products-registry";

/**
 * Exportação da Precificação: recorte atual da tela (tabela de preço +
 * família + busca) sobre o snapshot mais recente do registro local.
 * Somente campos reais; custo ausente fica vazio e margem nunca é
 * inventada. Zero chamada ao Omie — quem lê é a rota, do registro.
 */
export type PricingExportProduct = {
  omieCode: string;
  description: string;
  unitPriceMinor: number;
  tablePriceMinor: number | null;
  unit: string | null;
  ncm: string | null;
  ean: string | null;
  familyName: string | null;
  costCmcMinor: number | null;
  lastPurchaseMinor: number | null;
};

export type PricingExportFilters = { query: string; family: string; priceTable: string };

/** Mesmo recorte da tela: busca em descrição/código/EAN/NCM/família,
 * família exata (ou sem família) e, com tabela selecionada, só quem tem
 * preço nela. Sem filtro = base inteira do snapshot. */
export function applyPricingExportFilters(products: PricingExportProduct[], filters: PricingExportFilters): PricingExportProduct[] {
  const term = filters.query.trim().toLowerCase();
  return products.filter((p) => {
    if (filters.priceTable && p.tablePriceMinor == null) return false;
    if (filters.family === PRODUCTS_NO_FAMILY) { if (p.familyName?.trim()) return false; }
    else if (filters.family && p.familyName !== filters.family) return false;
    if (!term) return true;
    return [p.description, p.omieCode, p.ean ?? "", p.ncm ?? "", p.familyName ?? ""]
      .some((value) => value.toLowerCase().includes(term));
  });
}

export function pricingMarginPercent(priceMinor: number, costCmcMinor: number | null): number | null {
  if (costCmcMinor == null || priceMinor <= 0) return null;
  return Math.round(((priceMinor - costCmcMinor) / priceMinor) * 1000) / 10;
}

export function pricingSignal(priceMinor: number, costCmcMinor: number | null): string {
  if (costCmcMinor == null) return "sem custo";
  if (priceMinor <= costCmcMinor) return "abaixo do custo";
  const margin = pricingMarginPercent(priceMinor, costCmcMinor);
  return margin != null && margin < 20 ? "margem baixa" : "ok";
}

export const PRICING_EXPORT_HEADER = [
  "Código", "Descrição", "Família", "Unidade", "NCM", "EAN",
  "Tabela de preço", "Preço (R$)", "Custo CMC (R$)", "Última compra (R$)", "Margem %", "Sinal",
] as const;

export type PricingExportRow = Array<string | number | null>;

/** Linhas da planilha: dinheiro em reais (número), margem em % (número),
 * custo/margem ausentes como null (célula vazia), EAN/NCM como texto
 * para preservar zeros à esquerda. */
export function buildPricingExportRows(products: PricingExportProduct[], priceTableName: string): PricingExportRow[] {
  const rows: PricingExportRow[] = [[...PRICING_EXPORT_HEADER]];
  for (const p of products) {
    const priceMinor = p.tablePriceMinor ?? p.unitPriceMinor;
    rows.push([
      p.omieCode,
      p.description,
      p.familyName ?? "sem família",
      p.unit ?? "",
      p.ncm ?? "",
      p.ean ?? "",
      priceTableName,
      priceMinor / 100,
      p.costCmcMinor == null ? null : p.costCmcMinor / 100,
      p.lastPurchaseMinor == null ? null : p.lastPurchaseMinor / 100,
      pricingMarginPercent(priceMinor, p.costCmcMinor),
      pricingSignal(priceMinor, p.costCmcMinor),
    ]);
  }
  return rows;
}

const csvCell = (value: string | number | null, column: number): string => {
  if (value == null) return "";
  if (typeof value === "number") {
    // Dinheiro com 2 casas, margem com 1 — decimais pt-BR.
    return value.toLocaleString("pt-BR", column === 10
      ? { minimumFractionDigits: 1, maximumFractionDigits: 1 }
      : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return /[";\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
};

/** CSV para Excel brasileiro: BOM UTF-8, separador ; e decimais pt-BR. */
export function pricingExportCsv(rows: PricingExportRow[]): string {
  return "\uFEFF" + rows.map((row) => row.map(csvCell).join(";")).join("\r\n") + "\r\n";
}

export function slugifyExportPart(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "workspace";
}

/** Nome com workspace, tabela/família quando filtrado e data do snapshot. */
export function pricingExportFilename(input: {
  workspaceName: string; priceTableName?: string; family?: string; snapshotDate: string; format: "xlsx" | "csv";
}): string {
  const parts = ["precificacao", slugifyExportPart(input.workspaceName)];
  if (input.priceTableName) parts.push(slugifyExportPart(input.priceTableName));
  if (input.family) parts.push(slugifyExportPart(input.family === PRODUCTS_NO_FAMILY ? "sem-familia" : input.family));
  parts.push(input.snapshotDate.slice(0, 10));
  return `${parts.join("_")}.${input.format}`;
}
