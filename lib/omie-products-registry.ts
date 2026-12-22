/** Leitura do registro local de produtos Omie (Precificação). Sem custo:
 * erp_products guarda preço de venda; custo ainda não tem fonte. */
export const PRODUCTS_PAGE_SIZE = 50;
export const PRODUCTS_SNAPSHOT_LABEL = "Omie produtos";

export const PRODUCTS_NO_FAMILY = "__sem_familia__";
export function parseProductsQuery(params: URLSearchParams): { page: number; pageSize: number; query: string; family: string; priceTable: string } {
  const page = Math.max(1, Math.floor(Number(params.get("page") ?? 1)) || 1);
  const rawSize = Math.floor(Number(params.get("pageSize") ?? PRODUCTS_PAGE_SIZE)) || PRODUCTS_PAGE_SIZE;
  const pageSize = Math.min(100, Math.max(1, rawSize));
  return { page, pageSize, query: (params.get("q") ?? "").trim().slice(0, 120), family: (params.get("family") ?? "").trim().slice(0, 120), priceTable: (params.get("priceTable") ?? "").trim().slice(0, 60) };
}

/** Escapa curingas do ilike e separadores do filtro `or` do PostgREST. */
export function escapeIlikeTerm(term: string): string {
  return term.replace(/[\\%_,()"]/g, (ch) => (ch === "\\" || ch === "%" || ch === "_" ? `\\${ch}` : " ")).trim();
}

export function productsSearchFilter(query: string): string | null {
  const term = escapeIlikeTerm(query);
  if (!term) return null;
  return ["description", "omie_code", "ean", "ncm", "family_name"].map((col) => `${col}.ilike.%${term}%`).join(",");
}

export function totalPagesFor(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

export type ProductFamilySummary = { name: string; code: string | null; count: number };
/** Agrupa famílias do snapshot com contagem, maior primeiro; sem família por último. */
export function summarizeProductFamilies(rows: Array<{ family_name: string | null; family_code: string | null }>): { families: ProductFamilySummary[]; withFamily: number; withoutFamily: number } {
  const map = new Map<string, ProductFamilySummary>();
  let withoutFamily = 0;
  for (const row of rows) {
    const name = row.family_name?.trim();
    if (!name) { withoutFamily++; continue; }
    const cur = map.get(name) ?? { name, code: row.family_code ?? null, count: 0 };
    cur.count++; if (!cur.code && row.family_code) cur.code = row.family_code;
    map.set(name, cur);
  }
  const families = [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "pt-BR"));
  return { families, withFamily: rows.length - withoutFamily, withoutFamily };
}

export type PriceTableSummary = { code: string; name: string; active: boolean; count: number };
/** Agrupa tabelas de preço do snapshot com contagem de produtos, nome A-Z. */
export function summarizePriceTables(rows: Array<{ table_code: string; table_name: string; table_active: boolean }>): PriceTableSummary[] {
  const map = new Map<string, PriceTableSummary>();
  for (const row of rows) {
    const cur = map.get(row.table_code) ?? { code: row.table_code, name: row.table_name, active: row.table_active, count: 0 };
    cur.count++;
    map.set(row.table_code, cur);
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}
