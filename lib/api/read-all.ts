/**
 * Leitura local paginada única (lote 3 auditoria 2026-12-28).
 *
 * O PostgREST corta cada consulta em 1.000 linhas sem avisar: `.limit(10000)`
 * devolve só a primeira página e parece completo. Toda leitura local que
 * alimenta mesa, contador ou registro pagina por `range` até a página curta.
 * Quando um teto de produto existe (`maxRows`), a leitura busca uma linha
 * além dele para a flag `truncated` ser honesta — exatamente no teto não é
 * truncado, acima dele é, e nunca em silêncio.
 */
export const READ_ALL_PAGE_SIZE = 1000;

export type ReadAllPage<T> = { data: T[] | null; error: unknown };

export type ReadAllResult<T> = {
  rows: T[];
  /** Verdadeiro só quando existe linha além do teto declarado. */
  truncated: boolean;
};

export async function readAllRows<T>(
  page: (from: number, to: number) => PromiseLike<ReadAllPage<T>>,
  options: { pageSize?: number; maxRows?: number } = {}
): Promise<ReadAllResult<T>> {
  const pageSize = Math.max(1, Math.floor(options.pageSize ?? READ_ALL_PAGE_SIZE));
  const maxRows = options.maxRows === undefined
    ? Number.POSITIVE_INFINITY
    : Math.max(0, Math.floor(options.maxRows));
  // Uma linha sentinela além do teto prova o truncamento sem adivinhar.
  const target = Number.isFinite(maxRows) ? maxRows + 1 : Number.POSITIVE_INFINITY;
  const rows: T[] = [];
  for (let from = 0; rows.length < target; from += pageSize) {
    const size = Math.min(pageSize, target - rows.length);
    const { data, error } = await page(from, from + size - 1);
    if (error) throw error;
    const pageRows = data ?? [];
    rows.push(...pageRows);
    if (pageRows.length < size) break;
  }
  return {
    rows: Number.isFinite(maxRows) ? rows.slice(0, maxRows) : rows,
    truncated: rows.length > maxRows,
  };
}
