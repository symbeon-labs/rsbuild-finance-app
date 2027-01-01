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
  /** Nome de exibição: nome fantasia; razão social só como fallback. */
  counterparty_name: string;
  /** Razão social preservada para casar/buscar pelos dois nomes (JX 2026-12-29). */
  counterparty_legal_name: string | null;
  counterparty_doc: string | null;
  installment: string | null;
  /** Campos da planilha oficial de devolução (contrato §6). Null honesto
   * quando a API não entrega; nunca substituídos por outro campo. */
  registration_date: string | null;
  forecast_date: string | null;
  document_type_code: string | null;
  category_code: string | null;
  bank_account_code: number | null;
  /** codigo_lancamento_integracao: identidade externa do título. Nunca
   *  substituir pelo codigo_lancamento_omie (source_reference). */
  integration_code: string | null;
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
  /** Razão social por código, ao lado do nome fantasia de exibição. */
  counterpartyLegalNames?: Map<number, string>;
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
/**
 * Teto de segurança da paginação Omie (lote 3 auditoria 2026-12-28): não é
 * teto de produto — a leitura vai até `total_de_paginas`. Se o total passar
 * deste limite (100 mil registros por leitura), a sincronização falha
 * nomeada como incompleta em vez de gravar sucesso parcial e avançar o
 * watermark perdendo as páginas além do teto.
 */
export const OMIE_PAGINATION_SAFETY_MAX_PAGES = 1000;
const COUNTERPARTY_BATCH_SIZE = 100;
const PAUSE_MS = 300;

/** Falha nomeada de paginação incompleta: nunca vira sucesso parcial. */
export function omiePaginationIncomplete(detail: string): OmieClientError {
  return new OmieClientError(
    `Leitura Omie incompleta (${detail}). Nenhum sucesso foi gravado e o watermark não avançou; tente sincronizar de novo.`,
    "omie_pagination_incomplete"
  );
}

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
    counterparty_legal_name:
      (code ? enrichment?.counterpartyLegalNames?.get(code) : undefined)?.slice(0, 200) || null,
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
    integration_code: text(raw.codigo_lancamento_integracao).slice(0, 60) || null,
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
  /** Paginação percorreu todas as páginas reportadas (full ou incremental). */
  paginationComplete: boolean;
  /** Títulos lidos que o mapper recusou (sem id/vencimento/valor). */
  rejectedByMapper: number;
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
  label: string = call
): Promise<{ records: RawTitle[]; reportedTotal: number; pagesFetched: number; totalPages: number; complete: boolean }> {
  const records: RawTitle[] = [];
  let reportedTotal = 0;
  let totalPages = 1;
  let page = 0;
  while (page < totalPages) {
    page += 1;
    if (page > OMIE_PAGINATION_SAFETY_MAX_PAGES) {
      throw omiePaginationIncomplete(
        `${label}: ${totalPages} páginas reportadas acima do teto de segurança de ${OMIE_PAGINATION_SAFETY_MAX_PAGES}`
      );
    }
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
      // Completude não se presume: sem total_de_paginas/total_de_registros
      // válidos, assumir 1 página fecharia título por ausência e avançaria
      // o watermark sobre leitura truncada. Inválido é falha nomeada.
      const validTotal = (value: unknown): number | null => {
        if (typeof value !== "number" && typeof value !== "string") return null;
        if (typeof value === "string" && value.trim() === "") return null;
        const parsed = Number(value);
        return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
      };
      const reportedPages = validTotal(payload.total_de_paginas);
      const reportedRecords = validTotal(payload.total_de_registros);
      if (reportedPages === null || reportedRecords === null ||
          (reportedPages === 0 && (reportedRecords > 0 || list.length > 0)) ||
          (reportedRecords === 0 && list.length > 0)) {
        throw omiePaginationIncomplete(
          `${label}: totais de paginação inválidos (total_de_paginas=${String(payload.total_de_paginas)}, total_de_registros=${String(payload.total_de_registros)})`
        );
      }
      reportedTotal = reportedRecords;
      totalPages = reportedPages;
      if (totalPages > OMIE_PAGINATION_SAFETY_MAX_PAGES) {
        throw omiePaginationIncomplete(
          `${label}: ${totalPages} páginas reportadas acima do teto de segurança de ${OMIE_PAGINATION_SAFETY_MAX_PAGES}`
        );
      }
    }
    if (list.length === 0 && page < totalPages) {
      throw omiePaginationIncomplete(
        `${label}: página ${page} vazia antes do fim (${totalPages} páginas reportadas)`
      );
    }
  }
  // Páginas percorridas não bastam: página curta/repetida entrega menos
  // registros que o total reportado e a leitura não está completa.
  if (records.length < reportedTotal) {
    throw omiePaginationIncomplete(
      `${label}: ${records.length} registro(s) lido(s) de ${reportedTotal} reportado(s) em ${totalPages} página(s)`
    );
  }
  return { records, reportedTotal, pagesFetched: page, totalPages, complete: page >= totalPages };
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
  // Enriquecimento incompleto não é engolido: categoria/conta sem nome
  // regrediria o registro para código cru e o sucesso esconderia a falha.
  // Qualquer erro aqui falha a sincronização nomeado, sem watermark novo.
  const categories = await fetchPages(
    credentials,
    OMIE_READ_ENDPOINTS.categories.path,
    OMIE_READ_ENDPOINTS.categories.call,
    (page) => ({ pagina: page, registros_por_pagina: PAGE_SIZE }),
    "categoria_cadastro",
    fetchImpl,
    "categorias do enriquecimento"
  );
  for (const row of categories.records) {
    const code = text(row.codigo);
    const name = text(row.descricao);
    if (code && name) categoryNames.set(code, name);
  }
  const accounts = await fetchPages(
    credentials,
    OMIE_READ_ENDPOINTS.accounts.path,
    OMIE_READ_ENDPOINTS.accounts.call,
    (page) => ({ pagina: page, registros_por_pagina: PAGE_SIZE, apenas_importado_api: "N" }),
    "ListarContasCorrentes",
    fetchImpl,
    "contas do enriquecimento"
  );
  for (const row of accounts.records) {
    const code = Math.trunc(num(row.nCodCC));
    const label = [text(row.descricao), text(row.codigo_banco)].filter(Boolean).join(" · ");
    if (code && label) accountNames.set(code, label);
  }
  return {
    counterpartyNames: new Map(),
    counterpartyLegalNames: new Map(),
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
      (!enrichment.counterpartyNames.has(code) || !enrichment.counterpartyDocs.has(code) ||
        !(enrichment.counterpartyLegalNames?.has(code)))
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
    const counterpartyTotalPages = Math.max(1, Math.trunc(num(payload.total_de_paginas)) || 1);
    if (counterpartyTotalPages > 1) {
      throw omiePaginationIncomplete(
        `contrapartes: lote de ${batch.length} códigos reportou ${counterpartyTotalPages} páginas`
      );
    }
    for (const code of batch) attempted.add(code);
    const records = Array.isArray(payload.clientes_cadastro)
      ? (payload.clientes_cadastro as RawTitle[])
      : [];
    for (const row of records) {
      const code = Math.trunc(num(row.codigo_cliente_omie));
      if (!code) continue;
      // Conciliação exibe o nome fantasia, que é como a operação reconhece
      // a empresa; a razão social fica guardada ao lado para o motor e a
      // busca casarem pelos dois nomes (decisão de JX em 2026-12-29).
      const legalName = text(row.razao_social);
      const name = text(row.nome_fantasia) || legalName;
      if (name) enrichment.counterpartyNames.set(code, name);
      if (legalName) {
        enrichment.counterpartyLegalNames ??= new Map();
        enrichment.counterpartyLegalNames.set(code, legalName);
      }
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
    // Todas as páginas de movimentos do título: saldo parcial lido só da
    // primeira página pode ser o resumo antigo, não o autoritativo.
    const allMovements: unknown[] = [];
    let movementTotalPages = 1;
    for (let page = 1; page <= movementTotalPages; page += 1) {
      if (page > OMIE_PAGINATION_SAFETY_MAX_PAGES) {
        throw omiePaginationIncomplete(`movimentos do título parcial ${omieId}: ${movementTotalPages} páginas`);
      }
      if (page > 1) await new Promise((r) => setTimeout(r, PAUSE_MS));
      const payload = await executeOmieCall<Record<string, unknown>>({
        credentials,
        path: OMIE_READ_ENDPOINTS.movements.path,
        call: OMIE_READ_ENDPOINTS.movements.call,
        param: [{
          nPagina: page,
          nRegPorPagina: 50,
          nCodTitulo: omieId,
          cNatureza: side === "payable" ? "P" : "R",
          cTpLancamento: side === "payable" ? "CP" : "CR",
        }],
        fetchImpl,
      });
      const list = Array.isArray(payload.movimentos) ? payload.movimentos : [];
      allMovements.push(...list);
      if (page === 1) {
        movementTotalPages = Math.max(1, Math.trunc(num(payload.nTotPaginas ?? payload.total_de_paginas)) || 1);
      }
      if (list.length === 0 && page < movementTotalPages) {
        throw omiePaginationIncomplete(`movimentos do título parcial ${omieId}: página ${page} vazia de ${movementTotalPages}`);
      }
    }
    const balance = balanceFromMovement({ movimentos: allMovements }, omieId, side, amountMinor);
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
  status?: string | null;
  counterparty_name: string | null;
  counterparty_legal_name?: string | null;
  counterparty_doc: string | null;
  category?: string | null;
  bank_account?: string | null;
  /** Componentes da baixa local ativa (juros/multa/desconto). */
  settlement_interest_minor?: number | null;
  settlement_fine_minor?: number | null;
  settlement_discount_minor?: number | null;
  settlement_observation?: string | null;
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
    if (!next.counterparty_legal_name && current.counterparty_legal_name) {
      next.counterparty_legal_name = current.counterparty_legal_name;
    }
    // Enriquecimento que falhou nesta rodada não apaga nome já resolvido:
    // categoria/conta nomeadas nunca regridem para código cru.
    if (isRawOmieCode(next.category) && current.category && !isRawOmieCode(current.category)) {
      next.category = current.category;
    }
    if (isRawOmieCode(next.bank_account) && current.bank_account && !isRawOmieCode(current.bank_account)) {
      next.bank_account = current.bank_account;
    }
    // Componentes da baixa local não são apagados por listagem Omie sem
    // bloco de baixa (null): só componente vindo do Omie/histórico
    // sobrescreve. Sem isto, o upsert zerava juros/multa/desconto e a
    // composição da devolução perdia a prova.
    if (next.settlement_interest_minor == null && current.settlement_interest_minor != null) {
      next.settlement_interest_minor = Math.trunc(num(current.settlement_interest_minor));
    }
    if (next.settlement_fine_minor == null && current.settlement_fine_minor != null) {
      next.settlement_fine_minor = Math.trunc(num(current.settlement_fine_minor));
    }
    if (next.settlement_discount_minor == null && current.settlement_discount_minor != null) {
      next.settlement_discount_minor = Math.trunc(num(current.settlement_discount_minor));
    }
    if (!next.settlement_observation && current.settlement_observation) {
      next.settlement_observation = current.settlement_observation;
    }
    const localPaid = Math.max(0, Math.trunc(num(current.paid_amount_minor)));
    const localBalance = current.balance_minor == null
      ? null
      : Math.max(0, Math.trunc(num(current.balance_minor)));
    const hasLocalComponents =
      Math.trunc(num(current.settlement_interest_minor)) !== 0 ||
      Math.trunc(num(current.settlement_fine_minor)) !== 0 ||
      Math.trunc(num(current.settlement_discount_minor)) !== 0;
    // Baixa local ativa quitou o título (saldo local 0 com pago ou
    // componentes — ex.: desconto integral, pago 0). Fechamento por
    // ausência (saldo 0, pago 0, sem componentes) não é baixa: se o
    // título volta aberto no Omie, ele reabre.
    const localSettled = localBalance === 0 && (localPaid > 0 || hasLocalComponents);
    const omieStillOpen = ["open", "partially_paid", "pendente", "parcial"].includes(next.status);
    if (omieStillOpen && (localPaid > next.paid_amount_minor || localSettled)) {
      // Saldo pela composição da baixa, nunca amount-paid: quitado com
      // desconto (pago < principal) reabria como parcial, e pago com
      // juros era truncado no principal.
      next.paid_amount_minor = Math.max(localPaid, next.paid_amount_minor);
      next.balance_minor = Math.max(0,
        next.amount_minor
        + Math.trunc(num(next.settlement_interest_minor))
        + Math.trunc(num(next.settlement_fine_minor))
        - Math.trunc(num(next.settlement_discount_minor))
        - next.paid_amount_minor);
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
    counterpartyLegalNames: enrichmentInput?.counterpartyLegalNames ?? new Map(),
    counterpartyDocs: enrichmentInput?.counterpartyDocs ?? new Map(),
    categoryNames: enrichmentInput?.categoryNames ?? new Map(),
    accountNames: enrichmentInput?.accountNames ?? new Map(),
    counterpartyLookupAttempted: enrichmentInput?.counterpartyLookupAttempted ?? new Set(),
    titleBalances: enrichmentInput?.titleBalances ?? new Map(),
  };
  // Mantém as referências compartilhadas entre pagar e receber quando o
  // chamador passa o mesmo objeto de enriquecimento.
  if (enrichmentInput) {
    enrichmentInput.counterpartyLegalNames = enrichment.counterpartyLegalNames;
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
  const rejectedByMapper = uniqueRecords.length - rows.length;
  return {
    rows,
    reportedTotal,
    pagesFetched,
    // Fechar por ausência só na leitura completa dos abertos E sem título
    // recusado pelo mapper (recusado não é ausente).
    complete: window ? false : complete && rejectedByMapper === 0,
    paginationComplete: complete,
    rejectedByMapper,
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
  /** Total recebido/pago somado dos movimentos (detalhes.nValorMovCC). */
  receivedMinor: number;
  /** Total pago acumulado do título (resumo.nValPago, maior valor visto:
   * o resumo repete por movimento, somar duplicaria). */
  summaryPaidMinor: number;
  /** Data da baixa mais recente entre os movimentos (dDtPagto/dDtBaixa). */
  settlementDate: string | null;
  /** Algum movimento trouxe campo de quebra (mesmo zerado). */
  hasComponents: boolean;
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
  /** Pago gravado do total do movimento (nValorMovCC/resumo.nValPago). */
  paidFromMovement: number;
  /** Pago gravado da composição provada (movimento sem total). */
  paidFromComposition: number;
  /** Liquidados com data de baixa gravada (listagem ou movimento). */
  withSettlementDate: number;
  /** Nomes de campos de data vistos nos movimentos (diagnóstico: a data
   * real da baixa tem de estar entre eles; só nomes, nunca valores). */
  movementDateFields: string[];
  movementsComplete: boolean;
};

const MOVEMENT_DATE_PRIORITY = [
  "dDtPagto", "dDtBaixa", "dDtLancamento", "dDataLancamento",
  "dDtMovimento", "dDataMovimento", "dDtLanc", "data_pagamento",
  "data_baixa", "data_lancamento", "data_movimento",
];
const MOVEMENT_DATE_EXCLUDED = /venc|previs|emiss|registr|alter|inclus|cria/i;

/**
 * Data do movimento ListarMovimentos. Prova QA 2026-12-29 pós-ressync:
 * quebra e total gravaram, mas withSettlementDate = 0 em todos os blocos —
 * os nomes chutados (dDtPagto/dDtBaixa no topo/detalhes) não existem na
 * resposta real, e o painel Juros por mês (mês do pagamento) nasceu vazio
 * com 82 títulos de juros conhecidos. O movimento é um objeto aninhado
 * (detalhes/resumo provados; cabecalho é a terceira parte do mf): procurar
 * a data em todas as partes, primeiro pelos nomes de pagamento/lançamento
 * conhecidos, depois por qualquer campo de data que não seja vencimento/
 * previsão/emissão/registro. Devolve também os nomes vistos para a
 * cobertura nomear a fonte na próxima sync — nunca inventa data.
 */
export function movementSettlementDate(record: Record<string, unknown>): {
  date: string | null;
  dateFields: string[];
} {
  const parts: Record<string, unknown>[] = [record];
  for (const key of ["cabecalho", "detalhes", "resumo"]) {
    const part = record[key];
    if (part && typeof part === "object") parts.push(part as Record<string, unknown>);
  }
  const dateFields: string[] = [];
  const candidates = new Map<string, string>();
  for (const part of parts) {
    for (const [key, value] of Object.entries(part)) {
      if (!/dt|data/i.test(key) || typeof value !== "string") continue;
      const iso = omieDateToIso(value);
      if (!iso) continue;
      if (!dateFields.includes(key)) dateFields.push(key);
      if (!MOVEMENT_DATE_EXCLUDED.test(key) && !candidates.has(key)) {
        candidates.set(key, iso);
      }
    }
  }
  for (const key of MOVEMENT_DATE_PRIORITY) {
    const iso = candidates.get(key);
    if (iso) return { date: iso, dateFields };
  }
  const first = candidates.values().next();
  return { date: first.done ? null : first.value, dateFields };
}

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
): Promise<{ byTitle: Map<number, SettlementBreakdown>; complete: boolean; dateFields: string[] }> {
  const byTitle = new Map<number, SettlementBreakdown>();
  const dateFields: string[] = [];
  const nature = side === "payable" ? "P" : "R";
  let complete = false;
  let breakdownTotalPages = 1;
  for (let page = 1; page <= breakdownTotalPages; page++) {
    if (page > OMIE_PAGINATION_SAFETY_MAX_PAGES) {
      throw omiePaginationIncomplete(`movimentos da quebra de baixa: ${breakdownTotalPages} páginas`);
    }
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
      const summary = (record.resumo && typeof record.resumo === "object"
        ? record.resumo
        : {}) as Record<string, unknown>;
      const current = byTitle.get(omieId) ?? {
        interestMinor: 0, fineMinor: 0, discountMinor: 0, receivedMinor: 0,
        summaryPaidMinor: 0, settlementDate: null, hasComponents: false, movements: 0,
      };
      if (details.nJuros != null || details.nMulta != null || details.nDesconto != null) {
        current.hasComponents = true;
      }
      current.interestMinor += Math.round(num(details.nJuros) * 100);
      current.fineMinor += Math.round(num(details.nMulta) * 100);
      current.discountMinor += Math.round(num(details.nDesconto) * 100);
      current.receivedMinor += Math.round(Math.abs(num(details.nValorMovCC)) * 100);
      // Prova QA 2026-12-29: quebra gravou mas pago ficou = principal e
      // compositionDivergent deu 0 — detalhes.nValorMovCC não veio (ou veio
      // zerado) na resposta real. O total acumulado vive em resumo.nValPago,
      // o mesmo resumo que o saldo parcial já lê; repete por movimento,
      // então vale o maior, nunca a soma.
      current.summaryPaidMinor = Math.max(
        current.summaryPaidMinor,
        Math.round(Math.abs(num(summary.nValPago)) * 100)
      );
      // A listagem de títulos não entrega data de baixa (settlement_date
      // nula em todos os liquidados do QA); a data real é a do movimento,
      // em qualquer parte do objeto aninhado (ver movementSettlementDate).
      const movementDate = movementSettlementDate(record);
      for (const field of movementDate.dateFields) {
        if (!dateFields.includes(field)) dateFields.push(field);
      }
      if (movementDate.date && (!current.settlementDate || movementDate.date > current.settlementDate)) {
        current.settlementDate = movementDate.date;
      }
      current.movements += 1;
      byTitle.set(omieId, current);
    }
    if (page === 1) {
      breakdownTotalPages = Math.max(1, Math.trunc(num(payload.nTotPaginas ?? payload.total_de_paginas)) || 1);
      if (breakdownTotalPages > OMIE_PAGINATION_SAFETY_MAX_PAGES) {
        throw omiePaginationIncomplete(`movimentos da quebra de baixa: ${breakdownTotalPages} páginas`);
      }
    }
    if (list.length === 0 && page < breakdownTotalPages) {
      throw omiePaginationIncomplete(`movimentos da quebra de baixa: página ${page} vazia de ${breakdownTotalPages}`);
    }
    if (page >= breakdownTotalPages) complete = true;
  }
  if (!complete) {
    throw omiePaginationIncomplete("movimentos da quebra de baixa não percorreram todas as páginas");
  }
  return { byTitle, complete, dateFields };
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
): Promise<{ rows: SettledTitleRow[]; reportedTotal: number; complete: boolean; rejectedByMapper: number; settlementCoverage: SettlementCoverage }> {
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
    counterpartyLegalNames: enrichment?.counterpartyLegalNames ?? new Map(),
    counterpartyDocs: enrichment?.counterpartyDocs ?? new Map(),
    categoryNames: enrichment?.categoryNames ?? new Map(),
    accountNames: enrichment?.accountNames ?? new Map(),
    counterpartyLookupAttempted: enrichment?.counterpartyLookupAttempted ?? new Set(),
    titleBalances: enrichment?.titleBalances ?? new Map(),
  };
  if (enrichment) {
    enrichment.counterpartyLegalNames = fullEnrichment.counterpartyLegalNames;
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
    withDiscount: 0, compositionDivergent: 0, paidFromMovement: 0,
    paidFromComposition: 0, withSettlementDate: 0,
    movementDateFields: breakdowns.dateFields,
    movementsComplete: breakdowns.complete,
  };
  for (const row of rows) {
    if (row.status === "cancelled" || row.status === "cancelado") continue;
    settlementCoverage.settledTitles += 1;
    const breakdown = breakdowns.byTitle.get(Math.trunc(num(row.source_reference)));
    if (breakdown) {
      settlementCoverage.withBreakdown += 1;
      if (breakdown.interestMinor > 0) settlementCoverage.withInterest += 1;
      if (breakdown.fineMinor > 0) settlementCoverage.withFine += 1;
      if (breakdown.discountMinor > 0) settlementCoverage.withDiscount += 1;
      row.settlement_interest_minor = breakdown.interestMinor;
      row.settlement_fine_minor = breakdown.fineMinor;
      row.settlement_discount_minor = breakdown.discountMinor;
      if (!row.settlement_date && breakdown.settlementDate) {
        row.settlement_date = breakdown.settlementDate;
      }
      // Total pago com fonte nomeada, nesta ordem: total do movimento
      // (nValorMovCC somado ou resumo.nValPago acumulado); sem total no
      // movimento, a composição provada principal+juros+multa−desconto.
      // Divergência entre total e composição fica contada, nunca
      // sobrescrita em silêncio — o pago gravado é o total real.
      const movementTotalMinor = breakdown.receivedMinor > 0
        ? breakdown.receivedMinor
        : breakdown.summaryPaidMinor;
      const compositionMinor = row.amount_minor + breakdown.interestMinor
        + breakdown.fineMinor - breakdown.discountMinor;
      if (movementTotalMinor > 0 && breakdown.hasComponents
        && movementTotalMinor === row.amount_minor && compositionMinor !== movementTotalMinor
        && compositionMinor > 0) {
        // Total do movimento igual ao principal com quebra presente: é o
        // principal repetido (valor_pago do QA), não o recebido. A
        // composição provada é o total; divergência explicada, não contada.
        row.paid_amount_minor = compositionMinor;
        settlementCoverage.paidFromComposition += 1;
      } else if (movementTotalMinor > 0) {
        row.paid_amount_minor = movementTotalMinor;
        settlementCoverage.paidFromMovement += 1;
        if (breakdown.hasComponents && compositionMinor !== movementTotalMinor) {
          settlementCoverage.compositionDivergent += 1;
        }
      } else if (breakdown.hasComponents && compositionMinor > 0) {
        row.paid_amount_minor = compositionMinor;
        settlementCoverage.paidFromComposition += 1;
      }
    }
    if (row.settlement_date) settlementCoverage.withSettlementDate += 1;
  }
  return { rows, reportedTotal, complete, rejectedByMapper: uniqueRecords.length - rows.length, settlementCoverage };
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
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let totalPages = 1;
  for (let page = 1; page <= totalPages; page++) {
    if (page > OMIE_PAGINATION_SAFETY_MAX_PAGES) {
      throw omiePaginationIncomplete(`movimentos Omie: ${totalPages} páginas`);
    }
    if (page > 1) await sleep(PAUSE_MS);
    const payload = await executeOmieCall<Record<string, unknown>>({
      credentials,
      path: OMIE_READ_ENDPOINTS.movements.path,
      call: OMIE_READ_ENDPOINTS.movements.call,
      param: [{ nPagina: page, nRegPorPagina: 100, dDtPagtoDe: from, dDtPagtoAte: to }],
      fetchImpl: deps.fetchImpl,
      sleep: deps.sleep,
    });
    const list = (payload.movimentos ?? payload.listaMovimentos ?? []) as Array<Record<string, unknown>>;
    if (page === 1) {
      totalPages = Math.max(1, Math.trunc(num(payload.nTotPaginas ?? payload.total_de_paginas)) || 1);
      if (totalPages > OMIE_PAGINATION_SAFETY_MAX_PAGES) {
        throw omiePaginationIncomplete(`movimentos Omie: ${totalPages} páginas`);
      }
    }
    if (!Array.isArray(list) || (list.length === 0 && page < totalPages)) {
      throw omiePaginationIncomplete(`movimentos Omie: página ${page} vazia de ${totalPages}`);
    }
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
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let totalPages = 1;
  for (let page = 1; page <= totalPages; page++) {
    if (page > OMIE_PAGINATION_SAFETY_MAX_PAGES) {
      throw omiePaginationIncomplete(`produtos Omie: ${totalPages} páginas`);
    }
    if (page > 1) await sleep(PAUSE_MS);
    const result = await fetchOmieProductsPage(credentials, page, deps);
    if (page === 1) {
      totalPages = Math.max(1, result.totalPages);
      if (totalPages > OMIE_PAGINATION_SAFETY_MAX_PAGES) {
        throw omiePaginationIncomplete(`produtos Omie: ${totalPages} páginas`);
      }
    }
    if (!result.rows.length && page < totalPages) {
      throw omiePaginationIncomplete(`produtos Omie: página ${page} vazia de ${totalPages}`);
    }
    rows.push(...result.rows);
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
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let totalPages = 1;
  for (let page = 1; page <= totalPages; page++) {
    if (page > OMIE_PAGINATION_SAFETY_MAX_PAGES) {
      throw omiePaginationIncomplete(`tabelas de preço Omie: ${totalPages} páginas`);
    }
    if (page > 1) await sleep(PAUSE_MS);
    const payload = await executeOmieCall<Record<string, unknown>>({
      credentials, path: OMIE_READ_ENDPOINTS.priceTables.path, call: OMIE_READ_ENDPOINTS.priceTables.call,
      param: [{ nPagina: page, nRegPorPagina: 100 }],
      fetchImpl: deps.fetchImpl, sleep: deps.sleep,
    });
    const list = (payload.listaTabelasPreco ?? []) as Array<Record<string, unknown>>;
    if (page === 1) {
      totalPages = Math.max(1, Math.trunc(num(payload.nTotPaginas ?? payload.total_de_paginas)) || 1);
      if (totalPages > OMIE_PAGINATION_SAFETY_MAX_PAGES) {
        throw omiePaginationIncomplete(`tabelas de preço Omie: ${totalPages} páginas`);
      }
    }
    if (!Array.isArray(list) || (list.length === 0 && page < totalPages)) {
      throw omiePaginationIncomplete(`tabelas de preço Omie: página ${page} vazia de ${totalPages}`);
    }
    for (const t of list) {
      const code = String(t.nCodTabPreco ?? "").trim();
      const name = String(t.cNome ?? "").trim();
      if (!code || code === "0" || !name) continue;
      tables.push({ table_code: code, table_name: name, active: String(t.cAtiva ?? "S").toUpperCase() !== "N" });
    }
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
