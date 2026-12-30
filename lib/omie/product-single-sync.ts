/**
 * Sync de item único da Precificação (pedido JX 2026-12-29): escolher um
 * produto e sincronizar apenas ele com o Omie, somente leitura.
 *
 * Método por item ainda NÃO provado no QA — desenho defensivo:
 * - Produto: ConsultarProduto (geral/produtos) com codigo=omieCode. O
 *   código retornado (codigo/codigo_produto) precisa casar com o pedido;
 *   sem casamento, nada é gravado e a lacuna é nomeada.
 * - Custo: ListarPosEstoque com filtro candidato nCodProd (numérico),
 *   página 1 tamanho 1. Só grava se o item retornado tiver
 *   cCodigo == omieCode; filtro ignorado (outro produto) não grava custo.
 * - Tabelas: por tabela ativa conhecida do snapshot local,
 *   ListarTabelaItens com nCodTabPreco + filtro candidato nCodProd,
 *   página 1 tamanho 1. Só grava se cCodigoProduto == omieCode.
 *
 * Nunca varredura do catálogo, nunca escrita no Omie. Consumo por item:
 * 1 (produto) + 1 (custo, quando há código numérico) + nº de tabelas
 * ativas conhecidas. Camada não confirmada preserva o dado local.
 */
import { executeOmieCall, type OmieFetch } from "./read-only-client";
import {
  OMIE_READ_ENDPOINTS,
  type OmieEnvCredentials,
} from "./read-only-policy";

export type SingleSyncDeps = {
  fetchImpl?: OmieFetch;
  sleep?: (ms: number) => Promise<void>;
};

/** Campo ausente na resposta = undefined (preserva o local); presente e
 * vazio = null (o Omie afirmou ausência). Nunca apagar por omissão. */
export type SingleProductFields = {
  description?: string;
  unit_price_minor?: number;
  unit?: string | null;
  ncm?: string | null;
  ean?: string | null;
  family_code?: string | null;
  family_name?: string | null;
};

export type ParsedSingleProduct =
  | {
      ok: true;
      fields: SingleProductFields;
      /** codigo_produto numérico da resposta, para filtrar custo/tabelas. */
      numericCode: number | null;
      returnedCode: string;
    }
  | { ok: false; reason: "code_mismatch" | "code_absent" | "empty_response"; returnedCode: string | null };

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** ConsultarProduto pode devolver o cadastro direto ou aninhado; aceita as
 * formas conhecidas do ListarProdutos sem inventar campo novo. */
function productRecordOf(payload: unknown): Record<string, unknown> | null {
  const root = asRecord(payload);
  if (!root) return null;
  const nested = root.produto_servico_cadastro;
  if (Array.isArray(nested)) return asRecord(nested[0]);
  const nestedRecord = asRecord(nested);
  if (nestedRecord) return nestedRecord;
  return root;
}

function codeString(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function numericCodeOf(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : null;
}

/**
 * Parser + verificação de casamento do ConsultarProduto. Mesmos campos do
 * fetchOmieProductsPage (descrição, valor_unitario, unidade, ncm, ean,
 * família). Código retornado diferente/ausente = não gravar.
 */
export function parseConsultarProduto(payload: unknown, omieCode: string): ParsedSingleProduct {
  const item = productRecordOf(payload);
  if (!item) return { ok: false, reason: "empty_response", returnedCode: null };
  const codigo = codeString(item.codigo);
  const codigoProduto = codeString(item.codigo_produto);
  const returnedCode = codigo || codigoProduto || null;
  if (!returnedCode) return { ok: false, reason: "code_absent", returnedCode: null };
  const wanted = omieCode.trim();
  if (codigo !== wanted && codigoProduto !== wanted) {
    return { ok: false, reason: "code_mismatch", returnedCode };
  }
  const fields: SingleProductFields = {};
  if ("descricao" in item) {
    const description = String(item.descricao ?? "").trim();
    if (description) fields.description = description;
  }
  if ("valor_unitario" in item) {
    const price = Number(item.valor_unitario ?? 0);
    if (Number.isFinite(price)) fields.unit_price_minor = Math.round(Math.abs(price) * 100);
  }
  if ("unidade" in item) fields.unit = item.unidade ? String(item.unidade) : null;
  if ("ncm" in item) fields.ncm = item.ncm ? String(item.ncm) : null;
  if ("ean" in item) fields.ean = item.ean ? String(item.ean) : null;
  if ("codigo_familia" in item || "codInt_familia" in item) {
    const c = String(item.codigo_familia ?? item.codInt_familia ?? "").trim();
    fields.family_code = c && c !== "0" ? c : null;
  }
  if ("descricao_familia" in item || "nomeFamilia" in item) {
    const n = String(item.descricao_familia ?? item.nomeFamilia ?? "").trim();
    fields.family_name = n || null;
  }
  return {
    ok: true,
    fields,
    numericCode: numericCodeOf(item.codigo_produto) ?? numericCodeOf(item.codigo),
    returnedCode,
  };
}

/** Código numérico candidato ao filtro nCodProd: o da resposta do produto
 * ou, sem ele, o próprio omieCode quando ele já é numérico. */
export function candidateNumericCode(omieCode: string, numericCode: number | null): number | null {
  if (numericCode) return numericCode;
  return /^\d+$/.test(omieCode.trim()) ? numericCodeOf(omieCode.trim()) : null;
}

export type SingleCostResult =
  | {
      status: "synced";
      cost_cmc_minor: number | null;
      last_purchase_minor: number | null;
      stock_balance: number | null;
    }
  | { status: "not_confirmed"; reason: "filter_ignored" | "empty_response"; returnedCode: string | null };

/** Zero vira null — sem permissão/sem custo nunca vira margem inventada
 * (mesma régua do fetchOmieProductCostsPage). */
function costMinor(value: unknown): number | null {
  const n = Number(value ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}

/**
 * Custo do item: só confirma se algum item retornado tiver
 * cCodigo == omieCode. Retornou outro produto = filtro ignorado pelo
 * Omie; custo local é preservado, nunca sobrescrito com custo alheio.
 */
export function parseSingleProductCost(payload: unknown, omieCode: string): SingleCostResult {
  const root = asRecord(payload);
  const list = Array.isArray(root?.produtos) ? (root.produtos as Array<Record<string, unknown>>) : [];
  if (!list.length) return { status: "not_confirmed", reason: "empty_response", returnedCode: null };
  const wanted = omieCode.trim();
  const match = list.find((item) => codeString(item?.cCodigo) === wanted);
  if (!match) {
    return {
      status: "not_confirmed",
      reason: "filter_ignored",
      returnedCode: codeString(list[0]?.cCodigo ?? list[0]?.cCodInt) || null,
    };
  }
  return {
    status: "synced",
    cost_cmc_minor: costMinor(match.nCMC),
    last_purchase_minor: costMinor(match.nPrecoUltComp),
    stock_balance: Number.isFinite(Number(match.nSaldo)) ? Number(match.nSaldo) : null,
  };
}

export type SinglePriceTableRef = { table_code: string; table_name: string; table_active: boolean };

export type SinglePriceResult =
  | {
      status: "synced";
      table_code: string;
      table_name: string;
      table_active: boolean;
      omie_code: string;
      price_minor: number;
      original_minor: number | null;
      manual: boolean;
    }
  | {
      status: "not_confirmed";
      table_code: string;
      table_name: string;
      reason: "filter_ignored" | "empty_response" | "price_absent";
      returnedCode: string | null;
    };

/**
 * Preço do item numa tabela: só confirma se cCodigoProduto == omieCode e
 * nValorTabela > 0 (preço zero/ausente não apaga o preço local).
 */
export function parseSingleProductPrice(
  payload: unknown,
  table: SinglePriceTableRef,
  omieCode: string
): SinglePriceResult {
  const root = asRecord(payload);
  const holder = asRecord(root?.listaTabelaPreco);
  const list = Array.isArray(holder?.itensTabela)
    ? (holder.itensTabela as Array<Record<string, unknown>>)
    : [];
  if (!list.length) {
    return { status: "not_confirmed", table_code: table.table_code, table_name: table.table_name, reason: "empty_response", returnedCode: null };
  }
  const wanted = omieCode.trim();
  const match = list.find((item) => codeString(item?.cCodigoProduto) === wanted);
  if (!match) {
    return {
      status: "not_confirmed",
      table_code: table.table_code,
      table_name: table.table_name,
      reason: "filter_ignored",
      returnedCode: codeString(list[0]?.cCodigoProduto) || null,
    };
  }
  const price = Number(match.nValorTabela ?? 0);
  if (!Number.isFinite(price) || price <= 0) {
    return { status: "not_confirmed", table_code: table.table_code, table_name: table.table_name, reason: "price_absent", returnedCode: wanted };
  }
  const original = Number(match.nValorOriginal ?? 0);
  return {
    status: "synced",
    table_code: table.table_code,
    table_name: table.table_name,
    table_active: table.table_active,
    omie_code: wanted,
    price_minor: Math.round(price * 100),
    original_minor: Number.isFinite(original) && original > 0 ? Math.round(original * 100) : null,
    manual: String(match.cManual ?? "N").toUpperCase() === "S",
  };
}

/** Margem/sinal recalculados com a mesma régua da tela de Precificação. */
export function marginSignal(
  priceMinor: number,
  costCmcMinor: number | null
): { marginPercent: number | null; signal: "sem custo" | "abaixo do custo" | "margem baixa" | "ok" } {
  if (costCmcMinor == null) return { marginPercent: null, signal: "sem custo" };
  if (!(priceMinor > 0)) return { marginPercent: null, signal: "abaixo do custo" };
  const marginPercent = ((priceMinor - costCmcMinor) / priceMinor) * 100;
  return {
    marginPercent: Math.round(marginPercent * 10) / 10,
    signal: priceMinor <= costCmcMinor ? "abaixo do custo" : marginPercent < 20 ? "margem baixa" : "ok",
  };
}

export async function fetchOmieProductSingle(
  credentials: OmieEnvCredentials,
  omieCode: string,
  deps: SingleSyncDeps = {}
): Promise<ParsedSingleProduct> {
  const payload = await executeOmieCall<Record<string, unknown>>({
    credentials,
    path: OMIE_READ_ENDPOINTS.productSingle.path,
    call: OMIE_READ_ENDPOINTS.productSingle.call,
    param: [{ codigo: omieCode.trim() }],
    fetchImpl: deps.fetchImpl,
    sleep: deps.sleep,
  });
  return parseConsultarProduto(payload, omieCode);
}

export async function fetchOmieProductCostSingle(
  credentials: OmieEnvCredentials,
  input: { omieCode: string; numericCode: number; positionDate: string },
  deps: SingleSyncDeps = {}
): Promise<SingleCostResult> {
  const payload = await executeOmieCall<Record<string, unknown>>({
    credentials,
    path: OMIE_READ_ENDPOINTS.stockPosition.path,
    call: OMIE_READ_ENDPOINTS.stockPosition.call,
    param: [{
      nPagina: 1,
      nRegPorPagina: 1,
      dDataPosicao: input.positionDate,
      cExibeTodos: "S",
      codigo_local_estoque: 0,
      nCodProd: input.numericCode,
    }],
    fetchImpl: deps.fetchImpl,
    sleep: deps.sleep,
  });
  return parseSingleProductCost(payload, input.omieCode);
}

export async function fetchOmieProductPriceSingle(
  credentials: OmieEnvCredentials,
  input: { omieCode: string; numericCode: number; table: SinglePriceTableRef },
  deps: SingleSyncDeps = {}
): Promise<SinglePriceResult> {
  const payload = await executeOmieCall<Record<string, unknown>>({
    credentials,
    path: OMIE_READ_ENDPOINTS.priceTableItems.path,
    call: OMIE_READ_ENDPOINTS.priceTableItems.call,
    param: [{
      nPagina: 1,
      nRegPorPagina: 1,
      nCodTabPreco: Number(input.table.table_code),
      nCodProd: input.numericCode,
    }],
    fetchImpl: deps.fetchImpl,
    sleep: deps.sleep,
  });
  return parseSingleProductPrice(payload, input.table, input.omieCode);
}
