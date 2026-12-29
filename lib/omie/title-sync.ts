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
  /** Campos da planilha oficial de devolução (contrato §6). Null honesto
   * quando a API não entrega; nunca substituídos por outro campo. */
  registration_date: string | null;
  forecast_date: string | null;
  document_type_code: string | null;
  category_code: string | null;
  bank_account_code: number | null;
  omie_observation: string | null;
  installment_number: number | null;
  installment_count: number | null;
  settlement_interest_minor: number | null;
  settlement_fine_minor: number | null;
  settlement_discount_minor: number | null;
  settlement_observation: string | null;
};

export type OmieTitleBalance = {
  paidMinor: number;
  balanceMinor: number;
};

export type OmieEnrichment = {
  counterpartyNames: Map<number, string>;
  counterpartyDocs: Map<number, string>;
  categoryNames: Map<string, string>;
  accountNames: Map<number, string>;
  /** Códigos já consultados em ListarClientes nesta sincronização. */
  counterpartyLookupAttempted?: Set<number>;
  /** Saldo autoritativo de títulos parciais, por codigo_lancamento_omie. */
  titleBalances?: Map<number, OmieTitleBalance>;
};

export type OmieSyncCoverage = {
  counterpartyCodes: number;
  counterpartyNamesResolved: number;
  counterpartyDocsResolved: number;
  counterpartyNamesUnresolved: number;
  partialTitles: number;
  partialBalancesResolved: number;
};

type RawTitle = Record<string, unknown>;

const PAGE_SIZE = 100;
const MAX_PAGES = 60;
const ENRICHMENT_MAX_PAGES = 20;
const COUNTERPARTY_BATCH_SIZE = 100;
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

/** Parcela Omie vem "001/003" (atual/total). Sem esse formato, null. */
export function parseOmieInstallment(value: unknown): { number: number; count: number } | null {
  const m = /^(\d{1,3})\/(\d{1,3})$/.exec(text(value));
  if (!m) return null;
  const number = Number(m[1]);
  const count = Number(m[2]);
  return number > 0 && count > 0 && number <= count ? { number, count } : null;
}

function minorOrNull(value: unknown): number | null {
  if (value == null || text(String(value)) === "") return null;
  const n = num(value);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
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
  const cancelled = statusText.includes("CANCEL");
  const settled = !partial && !cancelled &&
    ["PAGO", "RECEBIDO", "LIQUIDADO", "BAIXADO"].some((status) => statusText === status || statusText.startsWith(`${status} `));
  const code = Math.trunc(num(raw.codigo_cliente_fornecedor)) || null;
  const name =
    (code ? counterpartyNames.get(code) : undefined) ||
    text(raw.nome_cliente) ||
    text(raw.nome_fornecedor) ||
    (code ? `Omie ${code}` : "Omie");
  const partialBalance = partial ? enrichment?.titleBalances?.get(omieId) : undefined;
  const balanceMinor = cancelled || settled
    ? 0
    : partialBalance
      ? Math.min(amountMinor, Math.max(0, partialBalance.balanceMinor))
      : amountMinor;
  const paidMinor = settled
    ? amountMinor
    : partialBalance && !cancelled
      ? amountMinor - balanceMinor
      : 0;
  // Bloco da baixa (pagamento/recebimento): juros/multa/desconto e
  // observação da baixa. Só existe quando há baixa registrada no Omie.
  const settlementBlock = ((side === "payable" ? raw.pagamento : raw.recebimento) ??
    raw.recebimento ?? raw.pagamento) as Record<string, unknown> | undefined;

  return {
    organization_id: organizationId,
    document_number:
      text(raw.numero_documento) || text(raw.numero_documento_fiscal) || String(omieId),
    due_date: dueDate,
    issue_date: omieDateToIso(text(raw.data_emissao)),
    amount_minor: amountMinor,
    paid_amount_minor: paidMinor,
    balance_minor: balanceMinor,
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
    status: cancelled
      ? (side === "payable" ? "cancelled" : "cancelado")
      : settled
        ? (side === "payable" ? "paid" : "baixado")
        : side === "payable"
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
    // Data de Registro é campo próprio (data_registro na listagem,
    // data_entrada na escrita). Sem ele, null — emissão não substitui.
    registration_date:
      omieDateToIso(text(raw.data_registro)) || omieDateToIso(text(raw.data_entrada)),
    forecast_date: omieDateToIso(text(raw.data_previsao)),
    document_type_code: text(raw.codigo_tipo_documento) || null,
    category_code: text(raw.codigo_categoria) || null,
    bank_account_code: Math.trunc(num(raw.id_conta_corrente)) || null,
    // Só vem preenchida porque pedimos exibir_obs: "S".
    omie_observation: text(raw.observacao).slice(0, 2000) || null,
    installment_number: parseOmieInstallment(raw.numero_parcela)?.number ?? null,
    installment_count: parseOmieInstallment(raw.numero_parcela)?.count ?? null,
    settlement_interest_minor: minorOrNull(settlementBlock?.juros),
    settlement_fine_minor: minorOrNull(settlementBlock?.multa),
    settlement_discount_minor: minorOrNull(settlementBlock?.desconto),
    settlement_observation: text(settlementBlock?.observacao).slice(0, 2000) || null,
  };
}

export type OmieTitleSyncWindow = {
  /** dd/mm/aaaa, inclusão ou alteração no Omie. */
  changedFrom: string;
  changedTo: string;
};

export type FetchOpenTitlesResult = {
  rows: SyncedTitleRow[];
  reportedTotal: number;
  pagesFetched: number;
  /** Verdadeiro só na leitura completa dos abertos; incremental nunca fecha por ausência. */
  complete: boolean;
  coverage: OmieSyncCoverage;
  mode: "full" | "incremental";
  window: OmieTitleSyncWindow | null;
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
  const categoryNames = new Map<string, string>();
  const accountNames = new Map<number, string>();
  // Contraparte não é mais lida varrendo as primeiras páginas do cadastro:
  // isso deixava de fora todo código além do teto. Os códigos reais dos
  // títulos são consultados em lote em fetchOpenOmieTitles.
  try {
    const { records } = await fetchPages(
      credentials,
      OMIE_READ_ENDPOINTS.categories.path,
      OMIE_READ_ENDPOINTS.categories.call,
      (page) => ({ pagina: page, registros_por_pagina: PAGE_SIZE }),
      "categoria_cadastro",
      fetchImpl,
      ENRICHMENT_MAX_PAGES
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
      ENRICHMENT_MAX_PAGES
    );
    for (const row of records) {
      const code = Math.trunc(num(row.nCodCC));
      const label = [text(row.descricao), text(row.codigo_banco)].filter(Boolean).join(" · ");
      if (code && label) accountNames.set(code, label);
    }
  } catch (error) {
    if (!(error instanceof OmieClientError)) throw error;
  }
  return {
    counterpartyNames: new Map(),
    counterpartyDocs: new Map(),
    categoryNames,
    accountNames,
    counterpartyLookupAttempted: new Set(),
    titleBalances: new Map(),
  };
}

async function fetchCounterpartiesByCode(
  credentials: OmieEnvCredentials,
  codes: number[],
  enrichment: OmieEnrichment,
  fetchImpl?: OmieFetch
): Promise<void> {
  const attempted = enrichment.counterpartyLookupAttempted ?? new Set<number>();
  enrichment.counterpartyLookupAttempted = attempted;
  const missing = [...new Set(codes)].filter(
    (code) => code > 0 && !attempted.has(code) &&
      (!enrichment.counterpartyNames.has(code) || !enrichment.counterpartyDocs.has(code))
  );
  for (let i = 0; i < missing.length; i += COUNTERPARTY_BATCH_SIZE) {
    const batch = missing.slice(i, i + COUNTERPARTY_BATCH_SIZE);
    if (i > 0) await new Promise((r) => setTimeout(r, PAUSE_MS));
    // Falha aqui não pode virar fallback silencioso: o upsert sobrescreveria
    // nomes/documentos já bons no banco. A sincronização falha visível.
    const payload = await executeOmieCall<Record<string, unknown>>({
      credentials,
      path: OMIE_READ_ENDPOINTS.clients.path,
      call: OMIE_READ_ENDPOINTS.clients.call,
      param: [{
        pagina: 1,
        registros_por_pagina: COUNTERPARTY_BATCH_SIZE,
        apenas_importado_api: "N",
        clientesPorCodigo: batch.map((code) => ({ codigo_cliente_omie: code })),
      }],
      fetchImpl,
    });
    for (const code of batch) attempted.add(code);
    const records = Array.isArray(payload.clientes_cadastro)
      ? (payload.clientes_cadastro as RawTitle[])
      : [];
    for (const row of records) {
      const code = Math.trunc(num(row.codigo_cliente_omie));
      if (!code) continue;
      // Conciliação identifica a empresa pelo nome fantasia, que é como a
      // operação a reconhece; razão social só entra quando não há fantasia.
      const name = text(row.nome_fantasia) || text(row.razao_social);
      if (name) enrichment.counterpartyNames.set(code, name);
      const doc = text(row.cnpj_cpf) || text(row.documento_exterior);
      if (doc) enrichment.counterpartyDocs.set(code, doc);
    }
  }
}

function balanceFromMovement(payload: Record<string, unknown>, omieId: number, side: OmieTitleSide, amountMinor: number): OmieTitleBalance | null {
  const movements = Array.isArray(payload.movimentos) ? payload.movimentos : [];
  const nature = side === "payable" ? "P" : "R";
  const candidates: OmieTitleBalance[] = [];
  for (const movement of movements) {
    if (!movement || typeof movement !== "object") continue;
    const record = movement as Record<string, unknown>;
    const details = (record.detalhes && typeof record.detalhes === "object"
      ? record.detalhes
      : {}) as Record<string, unknown>;
    const summary = (record.resumo && typeof record.resumo === "object"
      ? record.resumo
      : {}) as Record<string, unknown>;
    if (Math.trunc(num(details.nCodTitulo)) !== omieId) continue;
    const movementNature = text(details.cNatureza).toUpperCase();
    if (movementNature && movementNature !== nature) continue;
    const hasOpen = summary.nValAberto != null && text(String(summary.nValAberto)) !== "";
    const hasPaid = summary.nValPago != null && text(String(summary.nValPago)) !== "";
    if (!hasOpen && !hasPaid) continue;
    const balanceMinor = hasOpen
      ? Math.round(num(summary.nValAberto) * 100)
      : amountMinor - Math.round(num(summary.nValPago) * 100);
    if (balanceMinor < 0 || balanceMinor > amountMinor) continue;
    candidates.push({ paidMinor: amountMinor - balanceMinor, balanceMinor });
  }
  if (candidates.length === 0) return null;
  // Baixas do mesmo título repetem o resumo; divergência resolve pelo maior
  // valor já baixado, nunca pelo saldo cheio.
  return candidates.sort((a, b) => b.paidMinor - a.paidMinor)[0];
}

async function fetchPartialTitleBalances(
  credentials: OmieEnvCredentials,
  side: OmieTitleSide,
  records: RawTitle[],
  enrichment: OmieEnrichment,
  fetchImpl?: OmieFetch
): Promise<void> {
  const balances = enrichment.titleBalances ?? new Map<number, OmieTitleBalance>();
  enrichment.titleBalances = balances;
  const partials = records.filter((raw) => text(raw.status_titulo).toUpperCase().includes("PARCIAL"));
  const unresolved: number[] = [];
  for (const raw of partials) {
    const omieId = Math.trunc(num(raw.codigo_lancamento_omie));
    const amountMinor = Math.round(num(raw.valor_documento) * 100);
    if (!omieId || amountMinor <= 0 || balances.has(omieId)) continue;
    const payload = await executeOmieCall<Record<string, unknown>>({
      credentials,
      path: OMIE_READ_ENDPOINTS.movements.path,
      call: OMIE_READ_ENDPOINTS.movements.call,
      param: [{
        nPagina: 1,
        nRegPorPagina: 50,
        nCodTitulo: omieId,
        cNatureza: side === "payable" ? "P" : "R",
        cTpLancamento: side === "payable" ? "CP" : "CR",
      }],
      fetchImpl,
    });
    const balance = balanceFromMovement(payload, omieId, side, amountMinor);
    if (balance) balances.set(omieId, balance);
    else unresolved.push(omieId);
  }
  if (unresolved.length > 0) {
    // Persistir saldo cheio num título parcial é erro financeiro silencioso.
    throw new OmieClientError(
      `Não foi possível confirmar o saldo de ${unresolved.length} título(s) parcial(is) no Omie. Nenhum título foi sincronizado.`,
      "omie_partial_balance_unresolved"
    );
  }
}

function coverageOf(rows: SyncedTitleRow[], enrichment: OmieEnrichment): OmieSyncCoverage {
  const byCode = new Map<number, SyncedTitleRow>();
  for (const row of rows) {
    if (row.counterparty_code && !byCode.has(row.counterparty_code)) {
      byCode.set(row.counterparty_code, row);
    }
  }
  let namesResolved = 0;
  let docsResolved = 0;
  for (const [code, row] of byCode) {
    if (row.counterparty_name !== `Omie ${code}` && row.counterparty_name !== "Omie") namesResolved += 1;
    if (row.counterparty_doc) docsResolved += 1;
  }
  const partialRows = rows.filter((row) => row.status === "partially_paid" || row.status === "parcial");
  return {
    counterpartyCodes: byCode.size,
    counterpartyNamesResolved: namesResolved,
    counterpartyDocsResolved: docsResolved,
    counterpartyNamesUnresolved: byCode.size - namesResolved,
    partialTitles: partialRows.length,
    partialBalancesResolved: partialRows.filter(
      (row) => enrichment.titleBalances?.has(Math.trunc(num(row.source_reference)))
    ).length,
  };
}

export type ExistingSyncedTitle = {
  deduplication_key: string;
  paid_amount_minor: number | null;
  balance_minor: number | null;
  counterparty_name: string | null;
  counterparty_doc: string | null;
  category?: string | null;
  bank_account?: string | null;
};

/** Código cru de categoria ("1.01.03") ou conta ("1816838587"), sem nome. */
export function isRawOmieCode(value: string | null | undefined): boolean {
  return !!value && /^[0-9]+(\.[0-9]+)*$/.test(value.trim());
}

/**
 * A sincronização não apaga baixa local ainda não refletida no Omie nem
 * regride contraparte já resolvida para fallback/sem documento.
 */
export function preserveLocalTitleState(
  side: OmieTitleSide,
  rows: SyncedTitleRow[],
  existing: ExistingSyncedTitle[]
): SyncedTitleRow[] {
  const byKey = new Map(existing.map((row) => [row.deduplication_key, row]));
  return rows.map((row) => {
    const current = byKey.get(row.deduplication_key);
    if (!current) return row;
    const next = { ...row };
    const fallback = row.counterparty_code ? `Omie ${row.counterparty_code}` : "Omie";
    if ((next.counterparty_name === fallback || next.counterparty_name === "Omie") &&
        current.counterparty_name && current.counterparty_name !== fallback && current.counterparty_name !== "Omie") {
      next.counterparty_name = current.counterparty_name;
    }
    if (!next.counterparty_doc && current.counterparty_doc) {
      next.counterparty_doc = current.counterparty_doc;
    }
    // Enriquecimento que falhou nesta rodada não apaga nome já resolvido:
    // categoria/conta nomeadas nunca regridem para código cru.
    if (isRawOmieCode(next.category) && current.category && !isRawOmieCode(current.category)) {
      next.category = current.category;
    }
    if (isRawOmieCode(next.bank_account) && current.bank_account && !isRawOmieCode(current.bank_account)) {
      next.bank_account = current.bank_account;
    }
    const localPaid = Math.max(0, Math.trunc(num(current.paid_amount_minor)));
    const omieStillOpen = ["open", "partially_paid", "pendente", "parcial"].includes(next.status);
    if (omieStillOpen && localPaid > next.paid_amount_minor) {
      next.paid_amount_minor = Math.min(localPaid, next.amount_minor);
      next.balance_minor = next.amount_minor - next.paid_amount_minor;
      next.status = next.balance_minor === 0
        ? (side === "payable" ? "paid" : "baixado")
        : (side === "payable" ? "partially_paid" : "parcial");
    }
    return next;
  });
}

export async function fetchOpenOmieTitles(
  credentials: OmieEnvCredentials,
  organizationId: string,
  side: OmieTitleSide,
  counterpartyNames: Map<number, string>,
  fetchImpl?: OmieFetch,
  enrichmentInput?: Partial<OmieEnrichment>,
  window?: OmieTitleSyncWindow | null
): Promise<FetchOpenTitlesResult> {
  const enrichment: OmieEnrichment = {
    counterpartyNames,
    counterpartyDocs: enrichmentInput?.counterpartyDocs ?? new Map(),
    categoryNames: enrichmentInput?.categoryNames ?? new Map(),
    accountNames: enrichmentInput?.accountNames ?? new Map(),
    counterpartyLookupAttempted: enrichmentInput?.counterpartyLookupAttempted ?? new Set(),
    titleBalances: enrichmentInput?.titleBalances ?? new Map(),
  };
  // Mantém as referências compartilhadas entre pagar e receber quando o
  // chamador passa o mesmo objeto de enriquecimento.
  if (enrichmentInput) {
    enrichmentInput.counterpartyDocs = enrichment.counterpartyDocs;
    enrichmentInput.counterpartyLookupAttempted = enrichment.counterpartyLookupAttempted;
    enrichmentInput.titleBalances = enrichment.titleBalances;
  }
  const endpoint = side === "payable" ? OMIE_READ_ENDPOINTS.payables : OMIE_READ_ENDPOINTS.receivables;
  const { records, reportedTotal, pagesFetched, complete } = await fetchPages(
    credentials,
    endpoint.path,
    endpoint.call,
    (page) => window
      ? {
          pagina: page,
          registros_por_pagina: PAGE_SIZE,
          apenas_importado_api: "N",
          exibir_obs: "S",
          ordenar_por: "DATA_VENCIMENTO",
          filtrar_por_data_de: window.changedFrom,
          filtrar_por_data_ate: window.changedTo,
          filtrar_apenas_inclusao: "N",
          filtrar_apenas_alteracao: "N",
        }
      : {
          pagina: page,
          registros_por_pagina: PAGE_SIZE,
          apenas_importado_api: "N",
          exibir_obs: "S",
          filtrar_apenas_titulos_em_aberto: "S",
          ordenar_por: "DATA_VENCIMENTO",
        },
    side === "payable" ? "conta_pagar_cadastro" : "conta_receber_cadastro",
    fetchImpl
  );
  // A listagem por alteração pode repetir o mesmo título entre páginas;
  // o upsert não pode receber a mesma chave duas vezes no mesmo lote.
  const uniqueRecords = [...new Map(
    records.map((raw) => [Math.trunc(num(raw.codigo_lancamento_omie)), raw])
  ).values()];
  await fetchCounterpartiesByCode(
    credentials,
    uniqueRecords.map((raw) => Math.trunc(num(raw.codigo_cliente_fornecedor))),
    enrichment,
    fetchImpl
  );
  await fetchPartialTitleBalances(credentials, side, uniqueRecords, enrichment, fetchImpl);
  const rows = uniqueRecords
    .map((raw) => mapOmieTitle(organizationId, side, raw, counterpartyNames, enrichment))
    .filter((row): row is SyncedTitleRow => row !== null);
  return {
    rows,
    reportedTotal,
    pagesFetched,
    complete: window ? false : complete,
    coverage: coverageOf(rows, enrichment),
    mode: window ? "incremental" : "full",
    window: window ?? null,
  };
}

export type SettledTitleRow = SyncedTitleRow & { settlement_date: string | null };

export type SettlementBreakdown = {
  interestMinor: number;
  fineMinor: number;
  discountMinor: number;
  /** Total recebido/pago no movimento de conta corrente (nValorMovCC). */
  receivedMinor: number;
  movements: number;
};

export type SettlementCoverage = {
  settledTitles: number;
  withBreakdown: number;
  withInterest: number;
  withFine: number;
  withDiscount: number;
  /** Composição principal+juros+multa−desconto ≠ recebido: divergência nomeada. */
  compositionDivergent: number;
  movementsComplete: boolean;
};

/**
 * Quebra da baixa (juros/multa/desconto) por título.
 *
 * Prova da fonte (QA, 2026-12-28): 3.908 recebíveis liquidados no registro,
 * settlement_interest 100% nulo e pago = principal em 100% — a listagem de
 * títulos (ListarContasReceber) não entrega o bloco recebimento.juros.
 * ListarRecebimentosRealizados também não: devolve só o valor total.
 * A quebra vive em ListarMovimentos (financas/mf): detalhes.nJuros/nMulta/
 * nDesconto/nValorMovCC por nCodTitulo. Somente leitura, já na allowlist.
 */
export async function fetchSettlementBreakdowns(
  credentials: OmieEnvCredentials,
  side: OmieTitleSide,
  period: { de: string; ate: string },
  fetchImpl?: OmieFetch
): Promise<{ byTitle: Map<number, SettlementBreakdown>; complete: boolean }> {
  const byTitle = new Map<number, SettlementBreakdown>();
  const nature = side === "payable" ? "P" : "R";
  let complete = false;
  for (let page = 1; page <= 50; page++) {
    if (page > 1) await new Promise((r) => setTimeout(r, PAUSE_MS));
    const payload = await executeOmieCall<Record<string, unknown>>({
      credentials,
      path: OMIE_READ_ENDPOINTS.movements.path,
      call: OMIE_READ_ENDPOINTS.movements.call,
      param: [{
        nPagina: page,
        nRegPorPagina: 100,
        cNatureza: nature,
        cTpLancamento: side === "payable" ? "CP" : "CR",
        dDtPagtoDe: period.de,
        dDtPagtoAte: period.ate,
      }],
      fetchImpl,
    });
    const list = Array.isArray(payload.movimentos) ? payload.movimentos : [];
    for (const movement of list) {
      if (!movement || typeof movement !== "object") continue;
      const record = movement as Record<string, unknown>;
      const details = (record.detalhes && typeof record.detalhes === "object"
        ? record.detalhes
        : {}) as Record<string, unknown>;
      const omieId = Math.trunc(num(details.nCodTitulo));
      if (!omieId) continue;
      const movementNature = text(details.cNatureza).toUpperCase();
      if (movementNature && movementNature !== nature) continue;
      const current = byTitle.get(omieId) ?? {
        interestMinor: 0, fineMinor: 0, discountMinor: 0, receivedMinor: 0, movements: 0,
      };
      current.interestMinor += Math.round(num(details.nJuros) * 100);
      current.fineMinor += Math.round(num(details.nMulta) * 100);
      current.discountMinor += Math.round(num(details.nDesconto) * 100);
      current.receivedMinor += Math.round(Math.abs(num(details.nValorMovCC)) * 100);
      current.movements += 1;
      byTitle.set(omieId, current);
    }
    const totalPages = Math.max(1, Math.trunc(num(payload.nTotPaginas ?? payload.total_de_paginas)) || 1);
    if (page >= totalPages || list.length === 0) {
      complete = page >= totalPages;
      break;
    }
  }
  return { byTitle, complete };
}

/**
 * Histórico de títulos liquidados na Omie — é contra eles que o extrato
 * passado confere. Sem isto, a mesa só enxerga título aberto (futuro) e
 * movimento passado nunca casa (diagnóstico QA 2026-12-20).
 * Janela filtrar_por_data_* é inclusão/alteração na Omie; a data de baixa
 * real vem de data_pagamento/data_baixa quando presente.
 */
export async function fetchSettledOmieTitles(
  credentials: OmieEnvCredentials,
  organizationId: string,
  side: OmieTitleSide,
  period: { de: string; ate: string },
  counterpartyNames: Map<number, string>,
  fetchImpl?: OmieFetch,
  enrichment?: Partial<OmieEnrichment>
): Promise<{ rows: SettledTitleRow[]; reportedTotal: number; complete: boolean; settlementCoverage: SettlementCoverage }> {
  const endpoint = side === "payable" ? OMIE_READ_ENDPOINTS.payables : OMIE_READ_ENDPOINTS.receivables;
  const { records, reportedTotal, complete } = await fetchPages(
    credentials,
    endpoint.path,
    endpoint.call,
    (page) => ({
      pagina: page,
      registros_por_pagina: PAGE_SIZE,
      apenas_importado_api: "N",
      exibir_obs: "S",
      filtrar_apenas_titulos_em_aberto: "N",
      filtrar_por_status: "LIQUIDADO",
      filtrar_por_data_de: period.de,
      filtrar_por_data_ate: period.ate,
      ordenar_por: "DATA_VENCIMENTO",
    }),
    side === "payable" ? "conta_pagar_cadastro" : "conta_receber_cadastro",
    fetchImpl
  );
  // Contraparte é a identidade do match: sem enriquecer, o histórico grava
  // "Omie <código>" sem documento e o motor nunca reconhece o movimento
  // (diagnóstico operacional 2026-12-21: 100% dos liquidados sem nome).
  const fullEnrichment: OmieEnrichment = {
    counterpartyNames,
    counterpartyDocs: enrichment?.counterpartyDocs ?? new Map(),
    categoryNames: enrichment?.categoryNames ?? new Map(),
    accountNames: enrichment?.accountNames ?? new Map(),
    counterpartyLookupAttempted: enrichment?.counterpartyLookupAttempted ?? new Set(),
    titleBalances: enrichment?.titleBalances ?? new Map(),
  };
  if (enrichment) {
    enrichment.counterpartyDocs = fullEnrichment.counterpartyDocs;
    enrichment.counterpartyLookupAttempted = fullEnrichment.counterpartyLookupAttempted;
  }
  const uniqueRecords = [...new Map(
    records.map((raw) => [Math.trunc(num(raw.codigo_lancamento_omie)), raw])
  ).values()];
  await fetchCounterpartiesByCode(
    credentials,
    uniqueRecords.map((raw) => Math.trunc(num(raw.codigo_cliente_fornecedor))),
    fullEnrichment,
    fetchImpl
  );
  const rows: SettledTitleRow[] = [];
  for (const raw of uniqueRecords) {
    const base = mapOmieTitle(organizationId, side, raw, counterpartyNames, fullEnrichment);
    if (!base) continue;
    // O filtro LIQUIDADO da Omie mistura CANCELADO: cancelado não é baixa.
    if (base.status === "cancelled" || base.status === "cancelado") {
      rows.push({ ...base, settlement_date: null });
      continue;
    }
    const nested = (raw.recebimento ?? raw.pagamento) as Record<string, unknown> | undefined;
    const settlementDate =
      omieDateToIso(text(raw.data_pagamento)) ||
      omieDateToIso(text(raw.data_baixa)) ||
      omieDateToIso(text(raw.data_liquidacao)) ||
      omieDateToIso(text(nested?.data));
    const paidMinor =
      Math.round(num(raw.valor_pago) * 100) ||
      Math.round(num(nested?.valor) * 100) ||
      base.amount_minor;
    rows.push({
      ...base,
      status: side === "payable" ? "paid" : "baixado",
      paid_amount_minor: paidMinor,
      balance_minor: 0,
      settlement_date: settlementDate,
    });
  }
  // Quebra da baixa via ListarMovimentos: juros/multa/desconto reais da Omie
  // e pago = recebido total. Sem quebra, mantém o que a listagem deu —
  // nunca inventa juros. Divergência de composição fica nomeada na cobertura.
  const breakdowns = await fetchSettlementBreakdowns(credentials, side, period, fetchImpl);
  const settlementCoverage: SettlementCoverage = {
    settledTitles: 0, withBreakdown: 0, withInterest: 0, withFine: 0,
    withDiscount: 0, compositionDivergent: 0, movementsComplete: breakdowns.complete,
  };
  for (const row of rows) {
    if (row.status === "cancelled" || row.status === "cancelado") continue;
    settlementCoverage.settledTitles += 1;
    const breakdown = breakdowns.byTitle.get(Math.trunc(num(row.source_reference)));
    if (!breakdown) continue;
    settlementCoverage.withBreakdown += 1;
    if (breakdown.interestMinor > 0) settlementCoverage.withInterest += 1;
    if (breakdown.fineMinor > 0) settlementCoverage.withFine += 1;
    if (breakdown.discountMinor > 0) settlementCoverage.withDiscount += 1;
    row.settlement_interest_minor = breakdown.interestMinor;
    row.settlement_fine_minor = breakdown.fineMinor;
    row.settlement_discount_minor = breakdown.discountMinor;
    if (breakdown.receivedMinor > 0) row.paid_amount_minor = breakdown.receivedMinor;
    const compositionMinor = row.amount_minor + breakdown.interestMinor
      + breakdown.fineMinor - breakdown.discountMinor;
    if (breakdown.receivedMinor > 0 && compositionMinor !== breakdown.receivedMinor) {
      settlementCoverage.compositionDivergent += 1;
    }
  }
  return { rows, reportedTotal, complete, settlementCoverage };
}

export type OmieMovementRow = {
  movement_date: string;
  description: string;
  amount_minor: number;
  direction: "entrada" | "saída";
  document_number: string | null;
  category: string | null;
};

/** Movimentos financeiros da Omie: o outro lado do extrato para a conciliação. */
export async function fetchOmieMovements(
  credentials: OmieEnvCredentials,
  from: string,
  to: string,
  deps: { fetchImpl?: OmieFetch; sleep?: (ms: number) => Promise<void> } = {}
): Promise<OmieMovementRow[]> {
  const rows: OmieMovementRow[] = [];
  for (let page = 1; page <= 50; page++) {
    const payload = await executeOmieCall<Record<string, unknown>>({
      credentials,
      path: OMIE_READ_ENDPOINTS.movements.path,
      call: OMIE_READ_ENDPOINTS.movements.call,
      param: [{ nPagina: page, nRegPorPagina: 100, dDtPagtoDe: from, dDtPagtoAte: to }],
      fetchImpl: deps.fetchImpl,
      sleep: deps.sleep,
    });
    const list = (payload.movimentos ?? payload.listaMovimentos ?? []) as Array<Record<string, unknown>>;
    if (!Array.isArray(list) || !list.length) break;
    for (const m of list) {
      const value = Number(m.nValor ?? m.valor ?? 0);
      const dateRaw = String(m.dDtPagto ?? m.data_pagamento ?? m.dDtLanc ?? "");
      const parts = dateRaw.split("/");
      if (!value || parts.length !== 3) continue;
      rows.push({
        movement_date: `${parts[2]}-${parts[1]}-${parts[0]}`,
        description: String(m.cDescricao ?? m.descricao ?? m.cObs ?? "Movimento Omie"),
        amount_minor: Math.round(Math.abs(value) * 100),
        direction: value >= 0 ? "entrada" : "saída",
        document_number: m.cNumDoc ? String(m.cNumDoc) : null,
        category: m.cCodCateg ? String(m.cCodCateg) : null,
      });
    }
    const totalPages = Number(payload.nTotPaginas ?? payload.total_de_paginas ?? page);
    if (page >= totalPages) break;
  }
  return rows;
}

export type OmieProductRow = {
  omie_code: string; description: string; unit_price_minor: number;
  unit: string | null; ncm: string | null; ean: string | null;
  family_code: string | null; family_name: string | null;
};
/** Produtos Omie somente leitura: base da Precificação, sem escrever no Omie.
 * Uma página por chamada: catálogo grande em loop sequencial estoura o teto
 * da rota (504); o cliente pede página a página com progresso. */
export async function fetchOmieProductsPage(
  credentials: OmieEnvCredentials,
  page: number,
  deps: { fetchImpl?: OmieFetch; sleep?: (ms: number) => Promise<void> } = {}
): Promise<{ rows: OmieProductRow[]; page: number; totalPages: number; totalRecords: number }> {
  const payload = await executeOmieCall<Record<string, unknown>>({
    credentials, path: OMIE_READ_ENDPOINTS.products.path, call: OMIE_READ_ENDPOINTS.products.call,
    param: [{ pagina: page, registros_por_pagina: 100, apenas_importado_api: "N", filtrar_apenas_omiepdv: "N" }],
    fetchImpl: deps.fetchImpl, sleep: deps.sleep,
  });
  const list = (payload.produto_servico_cadastro ?? []) as Array<Record<string, unknown>>;
  const rows: OmieProductRow[] = [];
  if (Array.isArray(list)) for (const item of list) {
    const code = String(item.codigo ?? item.codigo_produto ?? "");
    if (!code) continue;
    rows.push({
      omie_code: code,
      description: String(item.descricao ?? "Produto Omie"),
      unit_price_minor: Math.round(Math.abs(Number(item.valor_unitario ?? 0)) * 100),
      unit: item.unidade ? String(item.unidade) : null,
      ncm: item.ncm ? String(item.ncm) : null,
      ean: item.ean ? String(item.ean) : null,
      // Família já separada no Omie (descricao_familia/codigo_familia);
      // código 0/vazio = sem família, nunca inventa agrupamento.
      family_code: (() => { const c = String(item.codigo_familia ?? item.codInt_familia ?? "").trim(); return c && c !== "0" ? c : null; })(),
      family_name: (() => { const n = String(item.descricao_familia ?? item.nomeFamilia ?? "").trim(); return n || null; })(),
    });
  }
  return { rows, page, totalPages: Math.max(1, Number(payload.total_de_paginas ?? page)), totalRecords: Number(payload.total_de_registros ?? rows.length) };
}
export async function fetchOmieProducts(
  credentials: OmieEnvCredentials,
  deps: { fetchImpl?: OmieFetch; sleep?: (ms: number) => Promise<void> } = {}
): Promise<OmieProductRow[]> {
  const rows: OmieProductRow[] = [];
  for (let page = 1; page <= 50; page++) {
    const result = await fetchOmieProductsPage(credentials, page, deps);
    rows.push(...result.rows);
    if (!result.rows.length || page >= result.totalPages) break;
  }
  return rows;
}

export type OmieProductCostRow = { omie_code: string; cost_cmc_minor: number | null; last_purchase_minor: number | null; stock_balance: number | null };
/** Custo Omie somente leitura, página a página: ListarPosEstoque traz nCMC
 * (custo médio contábil; 0 sem permissão de custo) e, quando a resposta
 * inclui, nPrecoUltComp. Zero vira null — sem permissão/sem custo nunca
 * vira margem inventada. */
export async function fetchOmieProductCostsPage(
  credentials: OmieEnvCredentials, page: number, positionDate: string,
  deps: { fetchImpl?: OmieFetch; sleep?: (ms: number) => Promise<void> } = {}
): Promise<{ rows: OmieProductCostRow[]; page: number; totalPages: number; totalRecords: number }> {
  const payload = await executeOmieCall<Record<string, unknown>>({
    credentials, path: OMIE_READ_ENDPOINTS.stockPosition.path, call: OMIE_READ_ENDPOINTS.stockPosition.call,
    param: [{ nPagina: page, nRegPorPagina: 100, dDataPosicao: positionDate, cExibeTodos: "S", codigo_local_estoque: 0 }],
    fetchImpl: deps.fetchImpl, sleep: deps.sleep,
  });
  const list = (payload.produtos ?? []) as Array<Record<string, unknown>>;
  const minor = (v: unknown) => { const n = Number(v ?? 0); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null; };
  const rows: OmieProductCostRow[] = [];
  if (Array.isArray(list)) for (const item of list) {
    const code = String(item.cCodigo ?? item.cCodInt ?? "");
    if (!code) continue;
    rows.push({ omie_code: code, cost_cmc_minor: minor(item.nCMC), last_purchase_minor: minor(item.nPrecoUltComp), stock_balance: Number.isFinite(Number(item.nSaldo)) ? Number(item.nSaldo) : null });
  }
  return { rows, page, totalPages: Math.max(1, Number(payload.nTotPaginas ?? page)), totalRecords: Number(payload.nTotRegistros ?? rows.length) };
}


export type OmiePriceTable = { table_code: string; table_name: string; active: boolean };
export type OmieProductPriceRow = { table_code: string; table_name: string; table_active: boolean; omie_code: string; price_minor: number; original_minor: number | null; manual: boolean };
/** Tabelas de preço Omie (Varejo/Atacado etc.) somente leitura:
 * ListarTabelasPreco lista as tabelas; ListarTabelaItens traz o preço
 * praticado por produto (nValorTabela). Nada é escrito no Omie. */
export async function fetchOmiePriceTables(
  credentials: OmieEnvCredentials,
  deps: { fetchImpl?: OmieFetch; sleep?: (ms: number) => Promise<void> } = {}
): Promise<OmiePriceTable[]> {
  const tables: OmiePriceTable[] = [];
  for (let page = 1; page <= 10; page++) {
    const payload = await executeOmieCall<Record<string, unknown>>({
      credentials, path: OMIE_READ_ENDPOINTS.priceTables.path, call: OMIE_READ_ENDPOINTS.priceTables.call,
      param: [{ nPagina: page, nRegPorPagina: 100 }],
      fetchImpl: deps.fetchImpl, sleep: deps.sleep,
    });
    const list = (payload.listaTabelasPreco ?? []) as Array<Record<string, unknown>>;
    if (!Array.isArray(list) || !list.length) break;
    for (const t of list) {
      const code = String(t.nCodTabPreco ?? "").trim();
      const name = String(t.cNome ?? "").trim();
      if (!code || code === "0" || !name) continue;
      tables.push({ table_code: code, table_name: name, active: String(t.cAtiva ?? "S").toUpperCase() !== "N" });
    }
    if (page >= Math.max(1, Number(payload.nTotPaginas ?? page))) break;
  }
  return tables;
}
export async function fetchOmiePriceTableItemsPage(
  credentials: OmieEnvCredentials, table: OmiePriceTable, page: number,
  deps: { fetchImpl?: OmieFetch; sleep?: (ms: number) => Promise<void> } = {}
): Promise<{ rows: OmieProductPriceRow[]; page: number; totalPages: number; totalRecords: number }> {
  const payload = await executeOmieCall<Record<string, unknown>>({
    credentials, path: OMIE_READ_ENDPOINTS.priceTableItems.path, call: OMIE_READ_ENDPOINTS.priceTableItems.call,
    param: [{ nPagina: page, nRegPorPagina: 100, nCodTabPreco: Number(table.table_code) }],
    fetchImpl: deps.fetchImpl, sleep: deps.sleep,
  });
  const holder = (payload.listaTabelaPreco ?? {}) as Record<string, unknown>;
  const list = (holder.itensTabela ?? []) as Array<Record<string, unknown>>;
  const rows: OmieProductPriceRow[] = [];
  if (Array.isArray(list)) for (const item of list) {
    const code = String(item.cCodigoProduto ?? "").trim();
    const price = Number(item.nValorTabela ?? 0);
    if (!code || !Number.isFinite(price) || price <= 0) continue;
    const original = Number(item.nValorOriginal ?? 0);
    rows.push({
      table_code: table.table_code, table_name: table.table_name, table_active: table.active,
      omie_code: code, price_minor: Math.round(price * 100),
      original_minor: Number.isFinite(original) && original > 0 ? Math.round(original * 100) : null,
      manual: String(item.cManual ?? "N").toUpperCase() === "S",
    });
  }
  return { rows, page, totalPages: Math.max(1, Number(payload.nTotPaginas ?? page)), totalRecords: Number(payload.nTotRegistros ?? rows.length) };
}
