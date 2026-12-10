/**
 * RSBUILD OS · Omie API Client (server-only)
 *
 * Credenciais resolvidas no servidor. Toda chamada passa pela allowlist
 * de somente leitura em lib/omie/read-only-policy.ts antes do fetch.
 *
 * Leitura já usada pelo fluxo de QA:
 *   - Financas.ContaReceber.ListarResumo
 */

import { executeOmieCall } from "./omie/read-only-client";

export { OmieClientError } from "./omie/read-only-policy";

export interface OmieCredentials {
  appKey: string;
  appSecret: string;
}

/** Título a receber retornado pelo Omie (campos relevantes para conciliação) */
export interface OmieTitleSummary {
  /** Código interno Omie do título */
  nCodTitulo: number;
  /** Código de integração (ID externo) */
  cCodIntTitulo: string;
  /** Número do documento (NF-e, Pedido etc.) */
  cNumDoc: string;
  /** Razão Social do cliente */
  cNomCliente: string;
  /** Data de vencimento DD/MM/AAAA */
  dDtVenc: string;
  /** Valor original do título em R$ */
  nValorTitulo: number;
  /** Saldo a receber (após parciais) */
  nValorSaldo: number;
  /** Status: "ABERTO" | "RECEBIDO" | "CANCELADO" */
  cStatus: string;
  /** Conta corrente prevista */
  cCodCC?: string;
  /** Categoria contábil */
  cCodCateg?: string;
}

export interface OmieListTitlesParams {
  /** Página (1-based) */
  nPagina?: number;
  /** Registros por página (máx. 500) */
  nRegPorPagina?: number;
  /** Filtro de status: "ABERTO" | "RECEBIDO" | "CANCELADO" */
  cStatus?: "ABERTO" | "RECEBIDO" | "CANCELADO";
  /** Data de vencimento inicial DD/MM/AAAA */
  dDtVencIni?: string;
  /** Data de vencimento final DD/MM/AAAA */
  dDtVencFim?: string;
}

export interface OmieListTitlesResponse {
  titles: OmieTitleSummary[];
  totalPages: number;
  totalRecords: number;
  currentPage: number;
}

async function callOmie<T>(
  credentials: OmieCredentials,
  service: string,
  call: string,
  params: Record<string, unknown>[]
): Promise<T> {
  return executeOmieCall<T>({ credentials, path: service, call, param: params });
}

/**
 * Lista títulos a receber no Omie com paginação automática (até 2000 registros).
 * Sempre filtra por status=ABERTO por padrão para evitar retrabalho.
 */
export async function listReceivableTitles(
  credentials: OmieCredentials,
  params: OmieListTitlesParams = {}
): Promise<OmieListTitlesResponse> {
  const page = params.nPagina ?? 1;
  const perPage = Math.min(params.nRegPorPagina ?? 500, 500);

  const filter: Record<string, unknown> = {
    nPagina: page,
    nRegPorPagina: perPage,
    cStatus: params.cStatus ?? "ABERTO",
  };
  if (params.dDtVencIni) filter["dDtVencIni"] = params.dDtVencIni;
  if (params.dDtVencFim) filter["dDtVencFim"] = params.dDtVencFim;

  const raw = await callOmie<{
    nTotPaginas: number;
    nTotRegistros: number;
    nPagina: number;
    conta_receber_cadastro?: RawOmieTitle[];
  }>(credentials, "financas/contareceber", "ListarResumo", [filter]);

  const rawList = raw.conta_receber_cadastro ?? [];

  const titles: OmieTitleSummary[] = rawList.map((r) => ({
    nCodTitulo: r.cabecTitulo?.nCodTitulo ?? 0,
    cCodIntTitulo: r.cabecTitulo?.cCodIntTitulo ?? "",
    cNumDoc: r.cabecTitulo?.cNumDoc ?? "",
    cNomCliente: r.cabecTitulo?.cNomCliente ?? "",
    dDtVenc: r.cabecTitulo?.dDtVenc ?? "",
    nValorTitulo: r.cabecTitulo?.nValorTitulo ?? 0,
    nValorSaldo: r.cabecTitulo?.nValorSaldo ?? r.cabecTitulo?.nValorTitulo ?? 0,
    cStatus: r.cabecTitulo?.cStatus ?? "ABERTO",
    cCodCC: r.cabecTitulo?.cCodCC,
    cCodCateg: r.cabecTitulo?.cCodCateg,
  }));

  return {
    titles,
    totalPages: raw.nTotPaginas ?? 1,
    totalRecords: raw.nTotRegistros ?? titles.length,
    currentPage: raw.nPagina ?? page,
  };
}

/** Busca todas as páginas até o limite definido (default: 4 páginas = 2000 títulos) */
export async function listAllReceivableTitles(
  credentials: OmieCredentials,
  params: Omit<OmieListTitlesParams, "nPagina"> = {},
  maxPages = 4
): Promise<OmieTitleSummary[]> {
  const all: OmieTitleSummary[] = [];
  let page = 1;

  while (page <= maxPages) {
    const res = await listReceivableTitles(credentials, { ...params, nPagina: page, nRegPorPagina: 500 });
    all.push(...res.titles);
    if (page >= res.totalPages) break;
    page++;
  }

  return all;
}

/**
 * Converte data Omie "DD/MM/AAAA" → ISO "YYYY-MM-DD".
 * Retorna null se o formato for inválido.
 */
export function omieToIsoDate(dDt: string): string | null {
  const m = dDt.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/**
 * Converte data ISO "YYYY-MM-DD" → formato Omie "DD/MM/AAAA".
 */
export function isoToOmieDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

// --- Tipos internos para mapeamento da resposta bruta da API ---

interface RawOmieTitle {
  cabecTitulo?: {
    nCodTitulo?: number;
    cCodIntTitulo?: string;
    cNumDoc?: string;
    cNomCliente?: string;
    dDtVenc?: string;
    nValorTitulo?: number;
    nValorSaldo?: number;
    cStatus?: string;
    cCodCC?: string;
    cCodCateg?: string;
  };
}
