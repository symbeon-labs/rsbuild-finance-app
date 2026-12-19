/**
 * Sincronização de títulos abertos do Omie para as tabelas internas que o
 * motor de conciliação consome. Somente leitura no Omie; a escrita é local
 * e idempotente pela chave `omie:<lado>:<codigo_lancamento_omie>`.
 */
import { executeOmieCall, type OmieFetch } from "./read-only-client";
import {
  OMIE_READ_ENDPOINTS,
  OmieClientError,
  type OmieEnvCredentials,
} from "./read-only-policy";

export type OmieTitleSide = "payable" | "receivable";

export type SyncedTitleRow = {
  organization_id: string;
  document_number: string;
  due_date: string;
  issue_date: string | null;
  amount_minor: number;
  paid_amount_minor: number;
  balance_minor: number;
  category: string;
  bank_account: string | null;
  source_system: "omie_api";
  source_reference: string;
  deduplication_key: string;
  status: string;
  notes: string;
  counterparty_code: number | null;
  counterparty_name: string;
  counterparty_doc: string | null;
  installment: string | null;
};

export type OmieEnrichment = {
  counterpartyNames: Map<number, string>;
  counterpartyDocs: Map<number, string>;
  categoryNames: Map<string, string>;
  accountNames: Map<number, string>;
};

type RawTitle = Record<string, unknown>;

const PAGE_SIZE = 100;
const MAX_PAGES = 60;
const CLIENT_MAX_PAGES = 20;
const PAUSE_MS = 300;

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
function num(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}
export function omieDateToIso(value: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

export function mapOmieTitle(
  organizationId: string,
  side: OmieTitleSide,
  raw: RawTitle,
  counterpartyNames: Map<number, string>,
  enrichment?: Partial<OmieEnrichment>
): SyncedTitleRow | null {
  const omieId = Math.trunc(num(raw.codigo_lancamento_omie));
  const dueDate = omieDateToIso(text(raw.data_vencimento));
  const amountMinor = Math.round(num(raw.valor_documento) * 100);
  if (!omieId || !dueDate || amountMinor <= 0) return null;

  const statusText = text(raw.status_titulo).toUpperCase();
  const partial = statusText.includes("PARCIAL");
  const code = Math.trunc(num(raw.codigo_cliente_fornecedor)) || null;
  const name =
    (code ? counterpartyNames.get(code) : undefined) ||
    text(raw.nome_cliente) ||
    text(raw.nome_fornecedor) ||
    (code ? `Omie ${code}` : "Omie");

  return {
    organization_id: organizationId,
    document_number:
      text(raw.numero_documento) || text(raw.numero_documento_fiscal) || String(omieId),
    due_date: dueDate,
    issue_date: omieDateToIso(text(raw.data_emissao)),
    amount_minor: amountMinor,
    paid_amount_minor: 0,
    balance_minor: amountMinor,
    category:
      enrichment?.categoryNames?.get(text(raw.codigo_categoria)) ||
      text(raw.codigo_categoria) ||
      side,
    bank_account:
      enrichment?.accountNames?.get(Math.trunc(num(raw.id_conta_corrente))) ||
      (raw.id_conta_corrente != null ? String(raw.id_conta_corrente) : null),
    source_system: "omie_api",
    source_reference: String(omieId),
    deduplication_key: `omie:${side}:${omieId}`,
    status:
      side === "payable"
        ? partial
          ? "partially_paid"
          : "open"
        : partial
          ? "parcial"
          : "pendente",
    notes: [
      `Omie: ${statusText || "EM ABERTO"}`,
      omieDateToIso(text(raw.data_previsao)) ? `previsão ${text(raw.data_previsao)}` : "",
      text(raw.numero_parcela) ? `parcela ${text(raw.numero_parcela)}` : "",
      text(raw.observacao),
    ].filter(Boolean).join(" · ").slice(0, 500),
    counterparty_code: code,
    counterparty_name: name.slice(0, 200),
    counterparty_doc: (code ? enrichment?.counterpartyDocs?.get(code) : undefined) || null,
    installment: text(raw.numero_parcela) || null,
  };
}

export type FetchOpenTitlesResult = {
  rows: SyncedTitleRow[];
  reportedTotal: number;
  pagesFetched: number;
  complete: boolean;
};

async function fetchPages(
  credentials: OmieEnvCredentials,
  path: string,
  call: string,
  paramForPage: (page: number) => Record<string, unknown>,
  listKey: string,
  fetchImpl?: OmieFetch,
  maxPages: number = MAX_PAGES
): Promise<{ records: RawTitle[]; reportedTotal: number; pagesFetched: number; complete: boolean }> {
  const records: RawTitle[] = [];
  let reportedTotal = 0;
  let totalPages = 1;
  let page = 0;
  while (page < Math.min(totalPages, maxPages)) {
    page += 1;
    if (page > 1) await new Promise((r) => setTimeout(r, PAUSE_MS));
    const payload = await executeOmieCall<Record<string, unknown>>({
      credentials,
      path,
      call,
      param: [paramForPage(page)],
      fetchImpl,
    });
    const list = Array.isArray(payload[listKey]) ? (payload[listKey] as RawTitle[]) : [];
    records.push(...list);
    if (page === 1) {
      reportedTotal = Math.trunc(num(payload.total_de_registros)) || list.length;
      totalPages = Math.trunc(num(payload.total_de_paginas)) || 1;
    }
    if (list.length === 0) break;
  }
  return { records, reportedTotal, pagesFetched: page, complete: page >= totalPages };
}

export async function fetchOmieEnrichment(
  credentials: OmieEnvCredentials,
  fetchImpl?: OmieFetch
): Promise<OmieEnrichment> {
  const names = new Map<number, string>();
  const docs = new Map<number, string>();
  const categoryNames = new Map<string, string>();
  const accountNames = new Map<number, string>();
  try {
    const { records } = await fetchPages(
      credentials,
      OMIE_READ_ENDPOINTS.clients.path,
      OMIE_READ_ENDPOINTS.clients.call,
      (page) => ({ pagina: page, registros_por_pagina: PAGE_SIZE, apenas_importado_api: "N" }),
      "clientes_cadastro",
      fetchImpl,
      CLIENT_MAX_PAGES
    );
    for (const row of records) {
      const code = Math.trunc(num(row.codigo_cliente_omie));
      const name = text(row.razao_social) || text(row.nome_fantasia);
      if (code && name) names.set(code, name);
      const doc = text(row.cnpj_cpf);
      if (code && doc) docs.set(code, doc);
    }
  } catch (error) {
    if (!(error instanceof OmieClientError)) throw error;
    // Nome é enriquecimento; a sincronização segue com o código Omie.
  }
  try {
    const { records } = await fetchPages(
      credentials,
      OMIE_READ_ENDPOINTS.categories.path,
      OMIE_READ_ENDPOINTS.categories.call,
      (page) => ({ pagina: page, registros_por_pagina: PAGE_SIZE }),
      "categoria_cadastro",
      fetchImpl,
      CLIENT_MAX_PAGES
    );
    for (const row of records) {
      const code = text(row.codigo);
      const name = text(row.descricao);
      if (code && name) categoryNames.set(code, name);
    }
  } catch (error) {
    if (!(error instanceof OmieClientError)) throw error;
  }
  try {
    const { records } = await fetchPages(
      credentials,
      OMIE_READ_ENDPOINTS.accounts.path,
      OMIE_READ_ENDPOINTS.accounts.call,
      (page) => ({ pagina: page, registros_por_pagina: PAGE_SIZE, apenas_importado_api: "N" }),
      "ListarContasCorrentes",
      fetchImpl,
      CLIENT_MAX_PAGES
    );
    for (const row of records) {
      const code = Math.trunc(num(row.nCodCC));
      const label = [text(row.descricao), text(row.codigo_banco)].filter(Boolean).join(" · ");
      if (code && label) accountNames.set(code, label);
    }
  } catch (error) {
    if (!(error instanceof OmieClientError)) throw error;
  }
  return { counterpartyNames: names, counterpartyDocs: docs, categoryNames, accountNames };
}

export async function fetchCounterpartyNames(
  credentials: OmieEnvCredentials,
  fetchImpl?: OmieFetch
): Promise<Map<number, string>> {
  return (await fetchOmieEnrichment(credentials, fetchImpl)).counterpartyNames;
}

export async function fetchOpenOmieTitles(
  credentials: OmieEnvCredentials,
  organizationId: string,
  side: OmieTitleSide,
  counterpartyNames: Map<number, string>,
  fetchImpl?: OmieFetch,
  enrichment?: Partial<OmieEnrichment>
): Promise<FetchOpenTitlesResult> {
  const endpoint = side === "payable" ? OMIE_READ_ENDPOINTS.payables : OMIE_READ_ENDPOINTS.receivables;
  const { records, reportedTotal, pagesFetched, complete } = await fetchPages(
    credentials,
    endpoint.path,
    endpoint.call,
    (page) => ({
      pagina: page,
      registros_por_pagina: PAGE_SIZE,
      apenas_importado_api: "N",
      filtrar_apenas_titulos_em_aberto: "S",
      ordenar_por: "DATA_VENCIMENTO",
    }),
    side === "payable" ? "conta_pagar_cadastro" : "conta_receber_cadastro",
    fetchImpl
  );
  const rows = records
    .map((raw) => mapOmieTitle(organizationId, side, raw, counterpartyNames, enrichment))
    .filter((row): row is SyncedTitleRow => row !== null);
  return { rows, reportedTotal, pagesFetched, complete };
}
