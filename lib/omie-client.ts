/**
 * RSBUILD OS · Omie API Client (server-only)
 *
 * Credenciais resolvidas no servidor. Toda chamada passa pela allowlist
 * de somente leitura em lib/omie/read-only-policy.ts antes do fetch.
 *
 * Leitura de títulos:
 *   - Financas.ContaReceber.ListarContasReceber
 */

import { executeOmieCall } from "./omie/read-only-client";
import { omiePaginationIncomplete, OMIE_PAGINATION_SAFETY_MAX_PAGES } from "./omie/title-sync";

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

export function buildListReceivableTitlesParam(params: OmieListTitlesParams = {}): Record<string, unknown> {
  const page = params.nPagina ?? 1;
  // ListarContasReceber aplica no máximo 100 registros por página.
  const perPage = Math.min(params.nRegPorPagina ?? 100, 100);
  const filter: Record<string, unknown> = {
    pagina: page,
    registros_por_pagina: perPage,
    apenas_importado_api: "N",
  };
  const status = params.cStatus ?? "ABERTO";
  if (status === "ABERTO") filter["filtrar_apenas_titulos_em_aberto"] = "S";
  if (status === "RECEBIDO") filter["filtrar_por_status"] = "LIQUIDADO";
  if (status === "CANCELADO") filter["filtrar_por_status"] = "CANCELADO";
  return filter;
}

/**
 * Lista títulos a receber no Omie via ListarContasReceber.
 * (O método legado ListarResumo não existe neste serviço e a Omie
 * responde HTTP 500 sem faultstring — era a causa do erro ao validar
 * credenciais no cadastro da integração.)
 */
export async function listReceivableTitles(
  credentials: OmieCredentials,
  params: OmieListTitlesParams = {}
): Promise<OmieListTitlesResponse> {
  const page = params.nPagina ?? 1;
  const raw = await callOmie<{
    total_de_paginas?: number;
    total_de_registros?: number;
    pagina?: number;
    conta_receber_cadastro?: RawOmieTitle[];
  }>(credentials, "financas/contareceber", "ListarContasReceber", [
    buildListReceivableTitlesParam(params),
  ]);

  const rawList = raw.conta_receber_cadastro ?? [];
  const titles: OmieTitleSummary[] = rawList.map((r) => ({
    nCodTitulo: r.codigo_lancamento_omie ?? 0,
    cCodIntTitulo: r.codigo_lancamento_integracao ?? "",
    cNumDoc: r.numero_documento ?? "",
    cNomCliente: r.nome_cliente ?? "",
    dDtVenc: r.data_vencimento ?? "",
    nValorTitulo: r.valor_documento ?? 0,
    nValorSaldo: r.valor_documento ?? 0,
    cStatus: r.status_titulo ?? "ABERTO",
    cCodCC: r.id_conta_corrente != null ? String(r.id_conta_corrente) : undefined,
    cCodCateg: r.codigo_categoria,
  }));

  return {
    titles,
    totalPages: raw.total_de_paginas ?? 1,
    totalRecords: raw.total_de_registros ?? titles.length,
    currentPage: raw.pagina ?? page,
  };
}

/**
 * Busca todas as páginas reportadas. Teto explícito atingido antes do fim
 * é falha nomeada de paginação incompleta, nunca lista parcial silenciosa.
 */
export async function listAllReceivableTitles(
  credentials: OmieCredentials,
  params: Omit<OmieListTitlesParams, "nPagina"> = {},
  maxPages: number = OMIE_PAGINATION_SAFETY_MAX_PAGES
): Promise<OmieTitleSummary[]> {
  const all: OmieTitleSummary[] = [];
  let totalPages = 1;
  for (let page = 1; page <= totalPages; page++) {
    if (page > maxPages) {
      throw omiePaginationIncomplete(`títulos a receber: ${totalPages} páginas acima do teto de ${maxPages}`);
    }
    const res = await listReceivableTitles(credentials, { ...params, nPagina: page, nRegPorPagina: 100 });
    if (page === 1) {
      totalPages = Math.max(1, res.totalPages);
      if (totalPages > maxPages) {
        throw omiePaginationIncomplete(`títulos a receber: ${totalPages} páginas acima do teto de ${maxPages}`);
      }
    }
    if (!res.titles.length && page < totalPages) {
      throw omiePaginationIncomplete(`títulos a receber: página ${page} vazia de ${totalPages}`);
    }
    all.push(...res.titles);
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
  codigo_lancamento_omie?: number;
  codigo_lancamento_integracao?: string;
  numero_documento?: string;
  nome_cliente?: string;
  data_vencimento?: string;
  valor_documento?: number;
  status_titulo?: string;
  id_conta_corrente?: number;
  codigo_categoria?: string;
}
