import type { DeliveryProof } from "../delivery";
import type { BankMovement, FinancialTitle as BankSuggestionTitle } from "../bank-title-reconciliation";
import type { FinancialRecord } from "../finance";
import { matchFinancialTitlesWithRecords, type FinancialTitle } from "../reconciliation-engine";
import { availableMinorFor, buildUsedMinorByMovement } from "../available-minor";
import { isValidNfeKey } from "../delivery";
import { monthBounds } from "./fingerprint";
import { usageChunks } from "./policy";
import {
  auditBankReconciliation,
  countDuplicateKeys,
  explainRecordMatch,
  fleetOccupancy,
  isUnclassifiedCategory,
  previewClassifications,
  previewMissingDocuments,
  previewSettlementBatch,
  summarizeParsedOrder,
  type ClassifiableRecord,
  type OpenTitle
} from "./domain";
import type { RubiOrgGrant } from "./policy";
import type { RubiExecutionPort, StoredProposal, WritePreview } from "./port";
import { RUBI_AGENT_SLUG } from "./catalog";
import { ACKNOWLEDGED_AGGREGATE_CATEGORY_LIKE } from "../reconciled-counter";

interface QueryError { message?: string; code?: string }
interface QueryResult<T> { data: T | null; error: QueryError | null; count?: number | null }

export interface RubiUserDb {
  from(table: string): RubiQuery;
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<QueryResult<unknown>>;
}

export interface RubiQuery extends PromiseLike<QueryResult<unknown>> {
  select(columns: string, options?: { count?: "exact"; head?: boolean }): RubiQuery;
  eq(column: string, value: unknown): RubiQuery;
  gte(column: string, value: unknown): RubiQuery;
  lt(column: string, value: unknown): RubiQuery;
  in(column: string, values: unknown[]): RubiQuery;
  neq(column: string, value: unknown): RubiQuery;
  like(column: string, pattern: string): RubiQuery;
  is(column: string, value: null | boolean): RubiQuery;
  order(column: string, options?: { ascending?: boolean }): RubiQuery;
  gt(column: string, value: unknown): RubiQuery;
  limit(count: number): RubiQuery;
  maybeSingle(): PromiseLike<QueryResult<unknown>>;
}

export function createRubiPort(db: RubiUserDb, organizationId: string): RubiExecutionPort {
  return {
    organizationId,
    cycleSummary: (month) => cycleSummary(db, organizationId, month),
    unclassified: (month) => countUnclassified(db, organizationId, month),
    ofxDuplicates: (month) => ofxDuplicates(db, organizationId, month),
    reconciliationStatus: (month) => reconciliationStatus(db, organizationId, month),
    reconciliationAudit: (month) => reconciliationAudit(db, organizationId, month),
    explainMatch: (recordId) => explainMatch(db, organizationId, recordId),
    titlesMissingProof: async (limit) => {
      try {
        const preview = await previewDocuments(db, organizationId, limit);
        const payload = preview.payload as { items: Array<{ risk: string }> };
        const risks: Record<string, number> = {};
        for (const item of payload.items) risks[item.risk] = (risks[item.risk] ?? 0) + 1;
        return { count: payload.items.length, risks, truncated: false };
      } catch (error) {
        if (error instanceof Error && error.message === "leitura_comprovantes_parcial") {
          return { count: 0, risks: {}, truncated: true };
        }
        throw error;
      }
    },
    parseOrder: async (text) => summarizeParsedOrder(text),
    fleet: async (totalBoxes) => fleetOccupancy(totalBoxes),
    nfeKey: async (key) => ({ valid: isValidNfeKey(key) }),
    accessSummary: () => accessSummary(db, organizationId),
    previewClassification: (month, limit) => previewClassification(db, organizationId, month, limit),
    previewDocuments: (limit) => previewDocuments(db, organizationId, limit),
    previewSettlement: (month) => previewSettlement(db, organizationId, month),
    applyClassification: (input) => applyClassification(db, input),
    applyDocuments: async () => ({ summary: "Lista de cobrança registrada na proposta. Nenhum título foi alterado e nenhuma mensagem foi enviada." }),
    applySettlement: async () => ({ summary: "Lote preparado e registrado na proposta. Nenhuma escrita no ERP e nenhuma baixa foram feitas.", erpWrite: false as const }),
    currentPreview: (toolName, args, boundPayload) => currentPreview(db, organizationId, toolName, args, boundPayload),
    createProposal: (input) => createProposal(db, organizationId, input),
    loadProposal: (id) => loadProposal(db, organizationId, id),
    completeProposal: (input) => completeProposal(db, input),
    tokensUsedToday: () => tokensUsedToday(db, organizationId),
    recordTokens: (tokens) => recordTokens(db, organizationId, tokens)
  };
}

export async function readRubiGrant(db: RubiUserDb, organizationId: string): Promise<RubiOrgGrant | null> {
  const result = await db.rpc("read_rubi_organization_grant", { p_organization_id: organizationId });
  if (result.error || result.data == null) return null;
  const row = (Array.isArray(result.data) ? result.data[0] : result.data) as {
    status?: string;
    capabilities?: unknown;
    expires_at?: string | null;
    access_mode?: string | null;
    entitled_environments?: unknown;
    daily_token_budget?: number | null;
  } | undefined;
  if (!row?.status) return null;
  return {
    status: row.status,
    capabilities: normalizeCapabilities(row.capabilities),
    expiresAt: row.expires_at ?? null,
    dailyTokenBudget: typeof row.daily_token_budget === "number" ? row.daily_token_budget : null,
    accessMode: typeof row.access_mode === "string" ? row.access_mode : null,
    entitledEnvironments: Array.isArray(row.entitled_environments)
      ? row.entitled_environments.filter((item): item is string => typeof item === "string")
      : null
  };
}

const PAGE_SIZE = 1000;
const MAX_PAGES = 10;

async function cycleSummary(db: RubiUserDb, organizationId: string, month: string) {
  const { start, end } = monthBounds(month);
  const unclassifiedScan = countUnclassified(db, organizationId, month);
  const [pendingRecords, unclassified, documentsPending, proposalsPending] = await Promise.all([
    countRows(db, "financial_records", (query) => query.eq("organization_id", organizationId).eq("status", "pendente").gte("transaction_date", start).lt("transaction_date", end)),
    unclassifiedScan.then((result) => result.count),
    countRows(db, "organization_documents", (query) => query.eq("organization_id", organizationId).eq("financial_competence", start).neq("status", "accepted")),
    countRows(db, "agent_action_proposals", (query) => query.eq("organization_id", organizationId).eq("status", "pending"))
  ]);
  return {
    pendingRecords,
    unclassified,
    documentsPending,
    proposalsPending,
    unclassifiedTruncated: (await unclassifiedScan).truncated
  };
}

async function countUnclassified(db: RubiUserDb, organizationId: string, month: string) {
  const scanned = await loadUnclassified(db, organizationId, month, Number.MAX_SAFE_INTEGER);
  return { count: scanned.records.length, truncated: scanned.truncated };
}

function toClassifiable(row: Record<string, unknown>): ClassifiableRecord {
  return {
    id: String(row.id),
    date: String(row.transaction_date).slice(0, 10),
    description: String(row.description ?? ""),
    amount: Number(row.amount_minor ?? 0) / 100,
    direction: row.direction === "saída" ? "saída" : "entrada",
    category: String(row.category ?? ""),
    updatedAt: String(row.updated_at ?? "")
  };
}

async function loadUnclassified(db: RubiUserDb, organizationId: string, month: string, limit: number): Promise<{ records: ClassifiableRecord[]; truncated: boolean }> {
  const { start, end } = monthBounds(month);
  const records: ClassifiableRecord[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    let query = db
      .from("financial_records")
      .select("id, transaction_date, description, amount_minor, direction, category, updated_at, status")
      .eq("organization_id", organizationId)
      .gte("transaction_date", start)
      .lt("transaction_date", end)
      .order("id", { ascending: true })
      .limit(PAGE_SIZE);
    if (cursor) query = query.gt("id", cursor);
    const result = await query;
    if (result.error) throw new Error("leitura_lancamentos");
    const rows = (result.data ?? []) as Array<Record<string, unknown>>;
    for (const row of rows) {
      if (!isUnclassifiedCategory(stringOrNull(row.category))) continue;
      records.push(toClassifiable(row));
      if (records.length >= limit) return { records: records.slice(0, limit), truncated: false };
    }
    if (rows.length < PAGE_SIZE) return { records, truncated: false };
    const next = String(rows[rows.length - 1]?.id ?? "");
    if (!next || next === cursor) return { records, truncated: true };
    cursor = next;
  }
  return { records, truncated: true };
}

async function loadRecordsByIds(db: RubiUserDb, organizationId: string, ids: string[]): Promise<ClassifiableRecord[]> {
  if (!ids.length) return [];
  const result = await db
    .from("financial_records")
    .select("id, transaction_date, description, amount_minor, direction, category, updated_at, status")
    .eq("organization_id", organizationId)
    .in("id", ids)
    .order("id", { ascending: true })
    .limit(ids.length);
  if (result.error) throw new Error("leitura_lancamentos");
  return ((result.data ?? []) as Array<Record<string, unknown>>).map(toClassifiable);
}

async function ofxDuplicates(db: RubiUserDb, organizationId: string, month: string) {
  const { start, end } = monthBounds(month);
  const keys: Array<string | null> = [];
  let cursor: string | null = null;
  let truncated = false;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    let query = db
      .from("financial_records")
      .select("id, deduplication_key")
      .eq("organization_id", organizationId)
      .gte("transaction_date", start)
      .lt("transaction_date", end)
      .order("id", { ascending: true })
      .limit(PAGE_SIZE);
    if (cursor) query = query.gt("id", cursor);
    const result = await query;
    if (result.error) throw new Error("leitura_importacao");
    const rows = (result.data ?? []) as Array<{ id?: string; deduplication_key?: string | null }>;
    keys.push(...rows.map((row) => row.deduplication_key ?? null));
    if (rows.length < PAGE_SIZE) return { ...countDuplicateKeys(keys), truncated: false };
    const next = String(rows[rows.length - 1]?.id ?? "");
    if (!next || next === cursor) {
      truncated = true;
      break;
    }
    cursor = next;
    truncated = page === MAX_PAGES - 1;
  }
  return { ...countDuplicateKeys(keys), truncated };
}

async function reconciliationStatus(db: RubiUserDb, organizationId: string, month: string) {
  const { start, end } = monthBounds(month);
  const scoped = (status: string) => countRows(db, "financial_records", (query) =>
    query.eq("organization_id", organizationId).eq("status", status).gte("transaction_date", start).lt("transaction_date", end));
  // Fonte única (lib/reconciled-counter): agregado reconhecido conta como
  // conciliado, não como ignorado. Decisão ativa já sincroniza o status.
  const [pending, reconciledStatus, ignoredTotal, aggregates] = await Promise.all([
    scoped("pendente"),
    scoped("conciliado"),
    scoped("ignorado"),
    countRows(db, "financial_records", (query) =>
      query.eq("organization_id", organizationId).eq("status", "ignorado")
        .like("category", ACKNOWLEDGED_AGGREGATE_CATEGORY_LIKE)
        .gte("transaction_date", start).lt("transaction_date", end))
  ]);
  return {
    pending,
    reconciled: reconciledStatus + aggregates,
    ignored: Math.max(0, ignoredTotal - aggregates)
  };
}

async function loadPagedRows(
  errorCode: string,
  buildQuery: (cursor: string | null) => RubiQuery
): Promise<{ rows: Array<Record<string, unknown>>; truncated: boolean }> {
  const rows: Array<Record<string, unknown>> = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const result = await buildQuery(cursor);
    if (result.error) throw new Error(errorCode);
    const pageRows = (result.data ?? []) as Array<Record<string, unknown>>;
    rows.push(...pageRows);
    if (pageRows.length < PAGE_SIZE) return { rows, truncated: false };
    const next = String(pageRows[pageRows.length - 1]?.id ?? "");
    if (!next || next === cursor) return { rows, truncated: true };
    cursor = next;
  }
  return { rows, truncated: true };
}

async function reconciliationAudit(db: RubiUserDb, organizationId: string, month: string) {
  const { start, end } = monthBounds(month);
  const [recordsPage, payablesPage, receivablesPage, accountsRes] = await Promise.all([
    loadPagedRows("leitura_conciliacao", (cursor) => {
      let query = db
        .from("financial_records")
        .select("id, transaction_date, description, amount_minor, direction, category, status, source_record_id, account_id")
        .eq("organization_id", organizationId)
        .eq("status", "pendente")
        .gte("transaction_date", start)
        .lt("transaction_date", end)
        .order("id", { ascending: true })
        .limit(PAGE_SIZE);
      return cursor ? query.gt("id", cursor) : query;
    }),
    loadPagedRows("leitura_titulos", (cursor) => {
      let query = db
        .from("payable_titles")
        .select("id, supplier_name, document_number, due_date, amount_minor, paid_amount_minor, balance_minor, status")
        .eq("organization_id", organizationId)
        .in("status", ["open", "partially_paid"])
        .order("id", { ascending: true })
        .limit(PAGE_SIZE);
      return cursor ? query.gt("id", cursor) : query;
    }),
    loadPagedRows("leitura_titulos", (cursor) => {
      let query = db
        .from("receivable_titles")
        .select("id, customer_name, document_number, due_date, amount_minor, paid_amount_minor, balance_minor, status, category")
        .eq("organization_id", organizationId)
        .is("legacy_migrated_at", null)
        .neq("category", "payable")
        .in("status", ["pendente", "parcial"])
        .order("id", { ascending: true })
        .limit(PAGE_SIZE);
      return cursor ? query.gt("id", cursor) : query;
    }),
    db.from("financial_accounts").select("id, bank_code, branch_id").eq("organization_id", organizationId).limit(500)
  ]);
  if (accountsRes.error) throw new Error("leitura_contas");

  let truncated = recordsPage.truncated || payablesPage.truncated || receivablesPage.truncated;
  let usedMinor = new Map<string, number>();

  if (recordsPage.rows.length > 0) {
    const [allocationsPage, settlementsPage] = await Promise.all([
      loadPagedRows("leitura_alocacoes", (cursor) => {
        const query = db
          .from("payable_payment_allocations")
          .select("id, financial_record_id, amount_minor")
          .eq("organization_id", organizationId)
          .eq("status", "confirmed")
          .order("id", { ascending: true })
          .limit(PAGE_SIZE);
        return cursor ? query.gt("id", cursor) : query;
      }),
      loadPagedRows("leitura_baixas", (cursor) => {
        const query = db
          .from("settlements")
          .select("id, financial_record_id, source_record_id, amount_minor")
          .eq("organization_id", organizationId)
          .in("status", ["confirmada", "exportada"])
          .order("id", { ascending: true })
          .limit(PAGE_SIZE);
        return cursor ? query.gt("id", cursor) : query;
      })
    ]);
    truncated = truncated || allocationsPage.truncated || settlementsPage.truncated;
    // Mesma régua da mesa/baixa: lib/available-minor, sem fórmula duplicada.
    usedMinor = buildUsedMinorByMovement(
      allocationsPage.rows.map((row) => ({
        financialRecordId: stringOrNull(row.financial_record_id),
        amountMinor: Number(row.amount_minor ?? 0)
      })),
      settlementsPage.rows.map((row) => ({
        financialRecordId: stringOrNull(row.financial_record_id),
        sourceRecordId: stringOrNull(row.source_record_id),
        amountMinor: Number(row.amount_minor ?? 0)
      }))
    );
  }

  const accountMeta = new Map<string, { bankCode?: string; branchId?: string }>();
  for (const row of (accountsRes.data ?? []) as Array<Record<string, unknown>>) {
    accountMeta.set(String(row.id), {
      bankCode: stringOrUndefined(row.bank_code),
      branchId: stringOrUndefined(row.branch_id)
    });
  }

  const movements: BankMovement[] = [];
  const records: FinancialRecord[] = [];
  for (const row of recordsPage.rows) {
    const id = String(row.id);
    const amountMinor = Number(row.amount_minor ?? 0);
    const availableMinor = availableMinorFor(amountMinor, id, usedMinor);
    const direction = row.direction === "saída" ? "saída" : "entrada";
    const accountId = stringOrUndefined(row.account_id);
    const meta = accountId ? accountMeta.get(accountId) : undefined;
    movements.push({
      id,
      transactionDate: String(row.transaction_date ?? "").slice(0, 10),
      description: String(row.description ?? ""),
      amountMinor,
      direction,
      sourceRecordId: stringOrNull(row.source_record_id),
      availableMinor
    });
    records.push({
      ...toFinancialRecord(row),
      accountId,
      bankCode: meta?.bankCode,
      branchId: meta?.branchId
    });
  }

  const toAuditTitle = (row: Record<string, unknown>, direction: "payable" | "receivable", nameKey: string): BankSuggestionTitle => {
    const amountMinor = Number(row.amount_minor ?? 0);
    const paidMinor = Number(row.paid_amount_minor ?? 0);
    const remainingMinor = Math.max(0, Number(row.balance_minor ?? (amountMinor - paidMinor)));
    return {
      id: String(row.id),
      direction,
      counterparty: String(row[nameKey] ?? ""),
      documentNumber: stringOrNull(row.document_number),
      dueDate: String(row.due_date ?? ""),
      amountMinor,
      remainingMinor
    };
  };

  const titles: BankSuggestionTitle[] = [
    ...payablesPage.rows.map((row) => toAuditTitle(row, "payable", "supplier_name")),
    ...receivablesPage.rows.map((row) => toAuditTitle(row, "receivable", "customer_name"))
  ];

  return auditBankReconciliation({ movements, titles, records, truncated });
}

async function explainMatch(db: RubiUserDb, organizationId: string, recordId: string) {
  const recordResult = await db
    .from("financial_records")
    .select("id, transaction_date, description, amount_minor, direction, category, status")
    .eq("organization_id", organizationId)
    .eq("id", recordId)
    .limit(1);
  if (recordResult.error) throw new Error("leitura_lancamento");
  const row = ((recordResult.data ?? []) as Array<Record<string, unknown>>)[0];
  if (!row) return { found: false, status: "no_match", confidence: "none", evidence: [], amountSign: "none" as const };
  if (row.status === "ignorado" || row.status === "conciliado") {
    return { found: true, status: String(row.status), confidence: "none", evidence: [], amountSign: "none" as const };
  }
  const record = toFinancialRecord(row);
  const { start, end } = monthBounds(String(row.transaction_date).slice(0, 7));
  const [receivables, payables, siblings] = await Promise.all([
    db.from("receivable_titles").select("id, document_number, customer_name, amount_minor, due_date, status").eq("organization_id", organizationId).in("status", ["pendente", "parcial"]).order("id", { ascending: true }).limit(200),
    db.from("payable_titles").select("id, document_number, supplier_name, amount_minor, due_date, status").eq("organization_id", organizationId).in("status", ["open", "partially_paid"]).order("id", { ascending: true }).limit(200),
    db.from("financial_records").select("id, transaction_date, description, amount_minor, direction, category, status").eq("organization_id", organizationId).eq("status", "pendente").gte("transaction_date", start).lt("transaction_date", end).order("id", { ascending: true }).limit(200)
  ]);
  if (receivables.error || payables.error || siblings.error) throw new Error("leitura_titulos");
  const titles = [
    ...((receivables.data ?? []) as Array<Record<string, unknown>>).map((title) => toTitle(title, "entrada", "customer_name")),
    ...((payables.data ?? []) as Array<Record<string, unknown>>).map((title) => toTitle(title, "saída", "supplier_name"))
  ];
  const records = ((siblings.data ?? []) as Array<Record<string, unknown>>).map(toFinancialRecord);
  if (!records.some((item) => item.id === record.id)) records.push(record);
  const explained = explainRecordMatch({ record, titles, records });
  const bounded = ((siblings.data ?? []) as unknown[]).length >= 200;
  return bounded ? { ...explained, evidence: [...explained.evidence, "amostra_limitada"] } : explained;
}

async function previewClassification(db: RubiUserDb, organizationId: string, month: string, limit: number, boundPayload?: unknown): Promise<WritePreview> {
  const boundIds = readBoundIds(boundPayload, "recordId");
  const records = boundIds
    ? await loadRecordsByIds(db, organizationId, boundIds)
    : (await loadUnclassified(db, organizationId, month, limit)).records;
  return previewClassifications(records, limit);
}

async function loadProofs(db: RubiUserDb, organizationId: string): Promise<{ proofs: Map<string, DeliveryProof>; truncated: boolean }> {
  const proofs = new Map<string, DeliveryProof>();
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    let query = db
      .from("delivery_proofs")
      .select("id, nfe_number, nfe_key, customer_name, nfe_amount_minor, issue_date, delivery_date, status, receiver_name, receiver_document, proof_file_url")
      .eq("organization_id", organizationId)
      .order("id", { ascending: true })
      .limit(PAGE_SIZE);
    if (cursor) query = query.gt("id", cursor);
    const result = await query;
    if (result.error) throw new Error("leitura_comprovantes");
    const rows = (result.data ?? []) as Array<Record<string, unknown>>;
    for (const row of rows) {
      const number = normalizeDocument(String(row.nfe_number ?? ""));
      if (!number) continue;
      proofs.set(number, {
        id: String(row.id),
        nfeNumber: String(row.nfe_number ?? ""),
        nfeKey: stringOrUndefined(row.nfe_key),
        customerName: String(row.customer_name ?? ""),
        nfeAmount: Number(row.nfe_amount_minor ?? 0) / 100,
        issueDate: String(row.issue_date ?? ""),
        deliveryDate: stringOrUndefined(row.delivery_date),
        status: (row.status as DeliveryProof["status"]) ?? "pendente_entrega",
        receiverName: stringOrUndefined(row.receiver_name),
        receiverDocument: stringOrUndefined(row.receiver_document),
        proofFileUrl: stringOrUndefined(row.proof_file_url)
      });
    }
    if (rows.length < PAGE_SIZE) return { proofs, truncated: false };
    const next = String(rows[rows.length - 1]?.id ?? "");
    if (!next || next === cursor) return { proofs, truncated: true };
    cursor = next;
  }
  return { proofs, truncated: true };
}

async function previewDocuments(db: RubiUserDb, organizationId: string, limit: number, boundPayload?: unknown): Promise<WritePreview> {
  const boundIds = readBoundIds(boundPayload, "titleId");
  let titlesQuery = db
    .from("receivable_titles")
    .select("id, document_number, customer_name, amount_minor, due_date, status")
    .eq("organization_id", organizationId)
    .in("status", ["pendente", "parcial"])
    .order("id", { ascending: true })
    .limit(boundIds ? boundIds.length : 200);
  if (boundIds) titlesQuery = titlesQuery.in("id", boundIds);
  const titlesResult = await titlesQuery;
  if (titlesResult.error) throw new Error("leitura_comprovantes");
  const proofsLoaded = await loadProofs(db, organizationId);
  if (proofsLoaded.truncated) throw new Error("leitura_comprovantes_parcial");
  const proofs = proofsLoaded.proofs;
  const titles: OpenTitle[] = ((titlesResult.data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id),
    documentNumber: String(row.document_number ?? ""),
    counterpartyName: String(row.customer_name ?? ""),
    amount: Number(row.amount_minor ?? 0) / 100,
    dueDate: String(row.due_date ?? ""),
    proof: proofs.get(normalizeDocument(String(row.document_number ?? "")))
  }));
  return previewMissingDocuments(titles, limit);
}

async function previewSettlement(db: RubiUserDb, organizationId: string, month: string, boundPayload?: unknown): Promise<WritePreview> {
  const { start, end } = monthBounds(month);
  const boundRecords = readBoundIds(boundPayload, "recordId");
  const boundTitles = readBoundIds(boundPayload, "titleId");
  let recordsQuery = db
    .from("financial_records")
    .select("id, transaction_date, description, amount_minor, direction, category, status")
    .eq("organization_id", organizationId)
    .eq("status", "pendente")
    .order("id", { ascending: true })
    .limit(boundRecords ? boundRecords.length : 200);
  recordsQuery = boundRecords
    ? recordsQuery.in("id", boundRecords)
    : recordsQuery.gte("transaction_date", start).lt("transaction_date", end);
  const recordsResult = await recordsQuery;
  const titleLimit = boundTitles ? boundTitles.length : 200;
  let receivableQuery = db.from("receivable_titles").select("id, document_number, customer_name, amount_minor, due_date, status").eq("organization_id", organizationId).in("status", ["pendente", "parcial"]).order("id", { ascending: true }).limit(titleLimit);
  let payableQuery = db.from("payable_titles").select("id, document_number, supplier_name, amount_minor, due_date, status").eq("organization_id", organizationId).in("status", ["open", "partially_paid"]).order("id", { ascending: true }).limit(titleLimit);
  if (boundTitles) {
    receivableQuery = receivableQuery.in("id", boundTitles);
    payableQuery = payableQuery.in("id", boundTitles);
  }
  const [receivables, payables] = await Promise.all([receivableQuery, payableQuery]);
  if (recordsResult.error || receivables.error || payables.error) throw new Error("leitura_lote");
  const records = ((recordsResult.data ?? []) as Array<Record<string, unknown>>).map(toFinancialRecord);
  const titles = [
    ...((receivables.data ?? []) as Array<Record<string, unknown>>).map((row) => toTitle(row, "entrada", "customer_name")),
    ...((payables.data ?? []) as Array<Record<string, unknown>>).map((row) => toTitle(row, "saída", "supplier_name"))
  ];
  const pairs = matchFinancialTitlesWithRecords(titles, records)
    .filter((result) => result.status === "matched" && result.record)
    .map((result) => ({ titleId: result.title.id, recordId: result.record!.id }));
  const preview = previewSettlementBatch(pairs);
  const partial = ((recordsResult.data ?? []) as unknown[]).length >= 200
    || ((receivables.data ?? []) as unknown[]).length >= 200
    || ((payables.data ?? []) as unknown[]).length >= 200;
  if (partial) preview.summary = `${preview.summary} A amostra usa os primeiros registros ordenados por identificador.`;
  return preview;
}

async function applyClassification(db: RubiUserDb, input: { proposalId: string; fingerprint: string; payloadHash: string }): Promise<{ summary: string; completed: true }> {
  const result = await db.rpc("apply_rubi_classification_proposal", {
    p_proposal_id: input.proposalId,
    p_expected_fingerprint: input.fingerprint,
    p_expected_payload_hash: input.payloadHash
  });
  if (result.error || !isRecord(result.data)) throw new Error(result.error?.message || "classificacao_nao_gravada");
  return { summary: String(result.data.summary ?? "Classificações gravadas na organização da sessão."), completed: true };
}

async function currentPreview(db: RubiUserDb, organizationId: string, toolName: string, args: Record<string, unknown>, boundPayload?: unknown): Promise<WritePreview> {
  if (toolName === "sugerir_classificacao_lancamentos") {
    return previewClassification(db, organizationId, String(args.month), numberArg(args.limit, 20), boundPayload);
  }
  if (toolName === "gerar_lista_cobranca_documentos") {
    return previewDocuments(db, organizationId, numberArg(args.limit, 20), boundPayload);
  }
  if (toolName === "preparar_lote_baixa") {
    return previewSettlement(db, organizationId, String(args.month), boundPayload);
  }
  throw new Error("ferramenta_sem_impressao");
}

async function createProposal(db: RubiUserDb, organizationId: string, input: Parameters<RubiExecutionPort["createProposal"]>[0]) {
  const result = await db.rpc("create_rubi_action_proposal", {
    p_organization_id: organizationId,
    p_tool_name: input.toolName,
    p_capability: input.capability,
    p_title: input.title,
    p_summary: input.summary,
    p_payload: { args: input.args, payload: input.payload },
    p_preview: input.preview,
    p_idempotency_key: input.idempotencyKey,
    p_payload_hash: input.payloadHash,
    p_input_fingerprint: input.fingerprint,
    p_approval_roles: input.approvalRoles,
    p_expires_at: input.expiresAt
  });
  if (result.error || typeof result.data !== "string") throw new Error("proposta_nao_criada");
  return { id: result.data, reused: false };
}

async function loadProposal(db: RubiUserDb, organizationId: string, id: string): Promise<StoredProposal | null> {
  const result = await db
    .from("agent_action_proposals")
    .select("id, organization_id, tool_name, capability, status, payload, input_fingerprint, payload_hash, approval_roles, expires_at, requested_by, execution_result")
    .eq("organization_id", organizationId)
    .eq("id", id)
    .limit(1);
  if (result.error) throw new Error("proposta_indisponivel");
  const row = ((result.data ?? []) as Array<Record<string, unknown>>)[0];
  if (!row) return null;
  const stored = isRecord(row.payload) ? row.payload : {};
  return {
    id: String(row.id),
    organizationId: String(row.organization_id),
    toolName: String(row.tool_name ?? ""),
    capability: String(row.capability ?? ""),
    status: String(row.status ?? ""),
    args: isRecord(stored.args) ? stored.args : {},
    payload: stored.payload ?? {},
    inputFingerprint: String(row.input_fingerprint ?? ""),
    payloadHash: String(row.payload_hash ?? ""),
    approvalRoles: Array.isArray(row.approval_roles) ? row.approval_roles.map(String) : [],
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    requestedBy: String(row.requested_by ?? ""),
    executionResult: row.execution_result ?? null
  };
}

async function completeProposal(db: RubiUserDb, input: Parameters<RubiExecutionPort["completeProposal"]>[0]) {
  const result = await db.rpc("complete_rubi_action_proposal", {
    p_proposal_id: input.id,
    p_decision: input.decision,
    p_expected_fingerprint: input.fingerprint,
    p_expected_payload_hash: input.payloadHash,
    p_result: input.result ?? {}
  });
  if (result.error || !isRecord(result.data)) throw new Error(result.error?.message || "proposta_nao_concluida");
  return {
    status: String(result.data.status ?? ""),
    idempotent: result.data.idempotent === true
  };
}

async function tokensUsedToday(db: RubiUserDb, organizationId: string): Promise<number> {
  const result = await db.rpc("rubi_tokens_used_today", { p_organization_id: organizationId });
  if (result.error || typeof result.data !== "number" || !Number.isFinite(result.data)) throw new Error("leitura_limite");
  return result.data;
}

async function recordTokens(db: RubiUserDb, organizationId: string, tokens: number): Promise<void> {
  for (const chunk of usageChunks(tokens)) {
    const result = await db.rpc("record_rubi_llm_usage", {
      p_organization_id: organizationId,
      p_tokens: chunk
    });
    if (result.error) throw new Error("medidor_indisponivel");
  }
}

async function accessSummary(db: RubiUserDb, organizationId: string) {
  const members = await db.from("organization_memberships").select("role").eq("organization_id", organizationId).limit(500);
  if (members.error) throw new Error("leitura_acessos");
  const roles: Record<string, number> = {};
  for (const row of (members.data ?? []) as Array<{ role?: string }>) {
    const role = row.role ?? "viewer";
    roles[role] = (roles[role] ?? 0) + 1;
  }
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const events = await db
    .from("audit_events")
    .select("event_type")
    .eq("organization_id", organizationId)
    .gte("occurred_at", since)
    .limit(200);
  if (events.error) throw new Error("leitura_auditoria");
  const types = new Set(((events.data ?? []) as Array<{ event_type?: string }>).map((row) => row.event_type).filter(Boolean));
  return { roles, recentEventTypes: types.size };
}

async function countRows(
  db: RubiUserDb,
  table: string,
  scope: (query: RubiQuery) => RubiQuery
): Promise<number> {
  const result = await scope(db.from(table).select("id", { count: "exact", head: true }));
  if (result.error) throw new Error(`leitura_${table}`);
  return result.count ?? 0;
}

function toFinancialRecord(row: Record<string, unknown>): FinancialRecord {
  return {
    id: String(row.id),
    date: String(row.transaction_date).slice(0, 10),
    description: String(row.description ?? ""),
    amount: Number(row.amount_minor ?? 0) / 100,
    direction: row.direction === "saída" ? "saída" : "entrada",
    category: String(row.category ?? ""),
    source: "Supabase",
    status: row.status === "conciliado" ? "conciliado" : "pendente"
  };
}

function toTitle(row: Record<string, unknown>, direction: "entrada" | "saída", nameKey: string): FinancialTitle {
  return {
    id: String(row.id),
    documentNumber: String(row.document_number ?? ""),
    counterpartyName: String(row[nameKey] ?? ""),
    amount: Number(row.amount_minor ?? 0) / 100,
    dueDate: String(row.due_date ?? ""),
    direction,
    status: "pendente"
  };
}

function normalizeDocument(value: string): string {
  return value.replace(/\D/g, "").replace(/^0+/, "");
}

function normalizeCapabilities(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function readBoundIds(payload: unknown, key: string): string[] | null {
  if (!isRecord(payload)) return null;
  const items = Array.isArray(payload.items) ? payload.items : Array.isArray(payload.pairs) ? payload.pairs : null;
  if (!items) return null;
  const ids = items
    .filter(isRecord)
    .map((item) => item[key])
    .filter((id): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id));
  return ids.length ? ids : null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function stringOrUndefined(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function numberArg(value: unknown, fallback: number): number {
  return typeof value === "number" ? value : fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
