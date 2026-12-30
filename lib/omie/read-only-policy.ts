/**
 * Política de somente leitura da API Omie.
 *
 * A allowlist é fechada: qualquer chamada fora dela é recusada antes do fetch,
 * inclusive outros métodos de lista ou consulta não validados para esta integração.
 * Verbos de escrita são recusados mesmo que alguém os acrescente à lista.
 *
 * Credenciais entram só por OMIE_APP_KEY e OMIE_APP_SECRET no servidor.
 */

export class OmieClientError extends Error {
  readonly code: string;
  constructor(message: string, code: string) {
    super(message);
    this.name = "OmieClientError";
    this.code = code;
  }
}

export const OMIE_API_ORIGIN = "https://app.omie.com.br/api/v1/";

/** Teto documentado pelo chamador. ListarContasPagar/Receber aplica no máximo 100. */
export const OMIE_MAX_REGISTROS_POR_PAGINA = 500;
export const OMIE_TITLE_PAGE_SIZE = 100;
export const OMIE_ACCOUNT_PAGE_SIZE = 100;
export const OMIE_COMPANY_PAGE_SIZE = 50;
/** 25 páginas × 100 = 2.500 títulos por lado. O cadastro completo (~85 mil) nunca é percorrido. */
export const OMIE_MAX_TITLE_PAGES = 25;
export const OMIE_MAX_ACCOUNT_PAGES = 5;
export const OMIE_MAX_COMPANY_PAGES = 5;
export const OMIE_TITLE_LIST_LIMIT = 200;
export const OMIE_PAGE_PAUSE_MS = 300;
export const OMIE_REQUEST_TIMEOUT_MS = 20_000;
/** Folga abaixo do maxDuration de 60s da rota, para devolver o que já foi lido. */
export const OMIE_ROUTE_BUDGET_MS = 45_000;
/** Espera de limite aceita dentro da rota. Acima disso a chamada responde 429. */
export const OMIE_ROUTE_MAX_RATE_LIMIT_DELAY_MS = 4_000;
/** Não abre outra página se sobrar menos que isto até o prazo da rota. */
export const OMIE_ROUTE_PAGE_RESERVE_MS = 8_000;
export const DEFAULT_OMIE_READ_MONTH = { year: 2026, month: 11 } as const;

export const OMIE_PERIOD_FILTER_NOTE =
  "O período usa filtrar_por_data_de e filtrar_por_data_ate (dd/mm/aaaa). Na documentação oficial do Omie, essas datas filtram inclusão ou alteração do lançamento — não o vencimento.";

export const OMIE_READ_ENDPOINTS = {
  companies: { path: "geral/empresas", call: "ListarEmpresas" },
  accounts: { path: "geral/contacorrente", call: "ListarContasCorrentes" },
  receivables: { path: "financas/contareceber", call: "ListarContasReceber" },
  payables: { path: "financas/contapagar", call: "ListarContasPagar" },
  clients: { path: "geral/clientes", call: "ListarClientes" },
  categories: { path: "geral/categorias", call: "ListarCategorias" },
  movements: { path: "financas/mf", call: "ListarMovimentos" },
  products: { path: "geral/produtos", call: "ListarProdutos" },
  /** Consulta de um produto (sync de item único da Precificação). Leitura;
   * o código retornado é verificado contra o pedido antes de gravar. */
  productSingle: { path: "geral/produtos", call: "ConsultarProduto" },
  stockPosition: { path: "estoque/consulta", call: "ListarPosEstoque" },
  priceTables: { path: "produtos/tabelaprecos", call: "ListarTabelasPreco" },
  priceTableItems: { path: "produtos/tabelaprecos", call: "ListarTabelaItens" },
} as const;

/**
 * ListarResumo permanece porque o fluxo de QA já o usa para leitura de títulos.
 * Não é chamada desta tela de produção.
 */
export const OMIE_READ_ONLY_ALLOWLIST = [
  OMIE_READ_ENDPOINTS.companies,
  OMIE_READ_ENDPOINTS.accounts,
  OMIE_READ_ENDPOINTS.receivables,
  OMIE_READ_ENDPOINTS.payables,
  OMIE_READ_ENDPOINTS.clients,
  OMIE_READ_ENDPOINTS.categories,
  OMIE_READ_ENDPOINTS.movements,
  OMIE_READ_ENDPOINTS.products,
  OMIE_READ_ENDPOINTS.productSingle,
  OMIE_READ_ENDPOINTS.stockPosition,
  OMIE_READ_ENDPOINTS.priceTables,
  OMIE_READ_ENDPOINTS.priceTableItems,
  { path: "financas/contareceber", call: "ListarResumo" },
] as const;

const FORBIDDEN_VERB =
  /^(incluir|alterar|excluir|upsert|lancar|lançar|baixar|cancelar|deletar|inativar|faturar|conciliar|desconciliar|associar|importar)/i;

const READ_PREFIX = /^(Listar|Consultar)/;

export function isForbiddenOmieVerb(call: string): boolean {
  return FORBIDDEN_VERB.test(call.trim());
}

export function normalizeOmiePath(path: string): string {
  return path.trim().replace(/^\/+|\/+$/g, "");
}

function allowlistKey(path: string, call: string): string {
  return `${normalizeOmiePath(path)} ${call.trim()}`;
}

const ALLOWED_KEYS = new Set(
  OMIE_READ_ONLY_ALLOWLIST.map((entry) => allowlistKey(entry.path, entry.call))
);

export function assertAllowlistIsStrictlyReadOnly(): void {
  for (const entry of OMIE_READ_ONLY_ALLOWLIST) {
    if (isForbiddenOmieVerb(entry.call) || !READ_PREFIX.test(entry.call)) {
      throw new OmieClientError(
        `Allowlist Omie inválida: ${entry.call} não é somente leitura.`,
        "omie_allowlist_invalid"
      );
    }
  }
}

export function assertOmieReadOnlyCall(path: string, call: string): void {
  const normalizedCall = call.trim();
  if (!/^[A-Za-z]+$/.test(normalizedCall) || isForbiddenOmieVerb(normalizedCall)) {
    throw new OmieClientError(
      `Chamada Omie recusada pela política de somente leitura: ${normalizedCall || "(vazia)"}.`,
      "omie_call_not_allowed"
    );
  }
  if (!ALLOWED_KEYS.has(allowlistKey(path, normalizedCall))) {
    throw new OmieClientError(
      `Chamada Omie recusada pela allowlist de somente leitura: ${normalizedCall}.`,
      "omie_call_not_allowed"
    );
  }
}

export type OmieMonthPeriod = {
  year: number;
  month: number;
  de: string;
  ate: string;
  label: string;
};

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function buildOmieMonthPeriod(year: number, month: number): OmieMonthPeriod {
  if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new OmieClientError("Informe um mês entre 01/2000 e 12/2100.", "omie_period_invalid");
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = pad2(month);
  return {
    year,
    month,
    de: `01/${mm}/${year}`,
    ate: `${pad2(lastDay)}/${mm}/${year}`,
    label: `${mm}/${year}`,
  };
}

export type OmieTitleListParam = {
  pagina: number;
  registros_por_pagina: number;
  apenas_importado_api: "N";
  ordenar_por: "DATA_VENCIMENTO";
  filtrar_por_data_de: string;
  filtrar_por_data_ate: string;
  filtrar_apenas_inclusao: "N";
  filtrar_apenas_alteracao: "N";
};

export function buildTitleListParam(period: OmieMonthPeriod, page: number, pageSize = OMIE_TITLE_PAGE_SIZE): OmieTitleListParam {
  if (!Number.isInteger(page) || page < 1) {
    throw new OmieClientError("Página Omie inválida.", "omie_page_invalid");
  }
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > OMIE_MAX_REGISTROS_POR_PAGINA) {
    throw new OmieClientError("registros_por_pagina acima do teto de 500.", "omie_page_invalid");
  }
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(period.de) || !/^\d{2}\/\d{2}\/\d{4}$/.test(period.ate)) {
    throw new OmieClientError("O período Omie precisa estar em dd/mm/aaaa.", "omie_period_invalid");
  }
  return {
    pagina: page,
    registros_por_pagina: pageSize,
    apenas_importado_api: "N",
    ordenar_por: "DATA_VENCIMENTO",
    filtrar_por_data_de: period.de,
    filtrar_por_data_ate: period.ate,
    filtrar_apenas_inclusao: "N",
    filtrar_apenas_alteracao: "N",
  };
}

export function isOmieRateLimit(status: number, faultstring: string, faultcode: string): boolean {
  if (status === 429 || status === 425) return true;
  const blob = `${faultstring} ${faultcode}`.toLowerCase();
  return /consumo redundante|bloquead|aguarde|too many|rate limit|misuse_api|soap-env:client-6|8020|redundante/.test(blob);
}

export function rateLimitDelayMs(attempt: number, faultstring: string): number {
  const waited = /aguarde\s+(\d+)\s+segundo/i.exec(faultstring);
  if (waited) {
    const seconds = Number(waited[1]);
    if (Number.isFinite(seconds) && seconds > 0) return Math.min(30_000, seconds * 1000);
  }
  const exponent = Math.max(0, attempt);
  return Math.min(8_000, 1_000 * 2 ** exponent);
}

export type OmieEnvCredentials = {
  appKey: string;
  appSecret: string;
};

export function readOmieEnvCredentials(env: Record<string, string | undefined>): OmieEnvCredentials | null {
  const appKey = env.OMIE_APP_KEY?.trim() ?? "";
  const appSecret = env.OMIE_APP_SECRET?.trim() ?? "";
  if (appKey.length < 8 || appSecret.length < 8) return null;
  return { appKey, appSecret };
}

export function redactSecrets(text: string, secrets: string[]): string {
  let output = text;
  for (const secret of secrets) {
    if (secret.length < 8) continue;
    output = output.split(secret).join("[redacted]");
  }
  return output;
}

export function containsSecret(text: string, credentials: OmieEnvCredentials): boolean {
  return text.includes(credentials.appKey) || text.includes(credentials.appSecret);
}
