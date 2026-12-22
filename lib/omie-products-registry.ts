/** Leitura do registro local de produtos Omie (Precificação). Sem custo:
 * erp_products guarda preço de venda; custo ainda não tem fonte. */
export const PRODUCTS_PAGE_SIZE = 50;
export const PRODUCTS_SNAPSHOT_LABEL = "Omie produtos";

export function parseProductsQuery(params: URLSearchParams): { page: number; pageSize: number; query: string } {
  const page = Math.max(1, Math.floor(Number(params.get("page") ?? 1)) || 1);
  const rawSize = Math.floor(Number(params.get("pageSize") ?? PRODUCTS_PAGE_SIZE)) || PRODUCTS_PAGE_SIZE;
  const pageSize = Math.min(100, Math.max(1, rawSize));
  return { page, pageSize, query: (params.get("q") ?? "").trim().slice(0, 120) };
}

/** Escapa curingas do ilike e separadores do filtro `or` do PostgREST. */
export function escapeIlikeTerm(term: string): string {
  return term.replace(/[\\%_,()"]/g, (ch) => (ch === "\\" || ch === "%" || ch === "_" ? `\\${ch}` : " ")).trim();
}

export function productsSearchFilter(query: string): string | null {
  const term = escapeIlikeTerm(query);
  if (!term) return null;
  return ["description", "omie_code", "ean", "ncm"].map((col) => `${col}.ilike.%${term}%`).join(",");
}

export function totalPagesFor(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}
