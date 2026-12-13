import type { DeliveryProof } from "../delivery";
import type { FinancialRecord } from "../finance";
import { matchFinancialTitlesWithRecords, type FinancialTitle } from "../reconciliation-engine";
import { isValidNfeKey } from "../delivery";
import { monthBounds } from "./fingerprint";
import { acceptedUsageTokens } from "./policy";
import {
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
  order(column: string, options?: { ascending?: boolean }): RubiQuery;
  limit(count: number): RubiQuery;
  maybeSingle(): PromiseLike<QueryResult<unknown>>;
}

export function createRubiPort(db: RubiUserDb, organizationId: string): RubiExecutionPort {
  return {
    organizationId,
    cycleSummary: (month) => cycleSummary(db, organizationId, month),
    unclassified: async (month, limit) => ({ count: (await loadUnclassified(db, organizationId, month, limit)).length }),
    ofxDuplicates: (month) => ofxDuplicates(db, organizationId, month),
    reconciliationStatus: (month) => reconciliationStatus(db, organizationId, month),
    explainMatch: (recordId) => explainMatch(db, organizationId, recordId),
    titlesMissingProof: async (limit) => {
      const preview = await previewDocuments(db, organizationId, limit);
      const payload = preview.payload as { items: Array<{ risk: string }> };
      const risks: Record<string, number> = {};
      for (const item of payload.items) risks[item.risk] = (risks[item.risk] ?? 0) + 1;
      return { count: payload.items.length, risks };
    },
    parseOrder: async (text) => summarizeParsedOrder(text),
    fleet: async (totalBoxes) => fleetOccupancy(totalBoxes),
    nfeKey: async (key) => ({ valid: isValidNfeKey(key) }),
    accessSummary: () => accessSummary(db, organizationId),
    previewClassification: (month, limit) => previewClassification(db, organizationId, month, limit),
    previewDocuments: (limit) => previewDocuments(db, organizationId, limit),
    previewSettlement: (month) => previewSettlement(db, organizationId, month),
    applyClassification: (payload) => applyClassification(db, organizationId, payload),
    applyDocuments: async () => ({ summary: "Lista de cobrança registrada na proposta. Nenhum título foi alterado e nenhuma mensagem foi enviada." }),
    applySettlement: async () => ({ summary: "Lote preparado e registrado na proposta. Nenhuma escrita no ERP e nenhuma baixa foram feitas.", erpWrite: false as const }),
    currentPreview: (toolName, args) => currentPreview(db, organizationId, toolName, args),
    createProposal: (input) => createProposal(db, organizationId, input),
    loadProposal: (id) => loadProposal(db, organizationId, id),
    completeProposal: (input) => completeProposal(db, input),
    tokensUsedToday: () => tokensUsedToday(db, organizationId),
    recordTokens: (tokens) => recordTokens(db, organizationId, tokens)
  };
}

export async function readRubiGrant(db: RubiUserDb, organizationId: string): Promise<RubiOrgGrant | null> {
  const primary = await db
    .from("agent_organization_grants")
    .select("status, capabilities, expires_at, access_mode, entitled_environments, agents!inner(slug)")
    .eq("organization_id", organizationId)
    .eq("agents.slug", RUBI_AGENT_SLUG)
    .limit(1);
  const result = await primary;
  if (result.error || !Array.isArray(result.data) || !result.data.length) return null;
  const row = result.data[0] as {
    status?: string;
    capabilities?: unknown;
    expires_at?: string | null;
    access_mode?: string | null;
    entitled_environments?: unknown;
  };
  const budgetQuery = await db
    .from("agent_organization_grants")
    .select("daily_token_budget, agents!inner(slug)")
    .eq("organization_id", organizationId)
    .eq("agents.slug", RUBI_AGENT_SLUG)
    .limit(1);
  const budgetResult = await budgetQuery;
  const budgetRow = Array.isArray(budgetResult.data) ? budgetResult.data[0] as { daily_token_budget?: number | null } : null;
  return {
    status: row.status ?? "suspended",
    capabilities: normalizeCapabilities(row.capabilities),
    expiresAt: row.expires_at ?? null,
    dailyTokenBudget: typeof budgetRow?.daily_token_budget === "number" ? budgetRow.daily_token_budget : null,
    accessMode: typeof row.access_mode === "string" ? row.access_mode : null,
    entitledEnvironments: Array.isArray(row.entitled_environments)
      ? row.entitled_environments.filter((item): item is string => typeof item === "string")
      : null
  };
}

async function cycleSummary(db: RubiUserDb, organizationId: string, month: string) {
  const { start, end } = monthBounds(month);
  const [pendingRecords, unclassified, documentsPending, proposalsPending] = await Promise.all([
    countRows(db, "financial_records", (query) => query.eq("organization_id", organizationId).eq("status", "pendente").gte("transaction_date", start).lt("transaction_date", end)),
    loadUnclassified(db, organizationId, month, 500).then((rows) => rows.length),
    countRows(db, "organization_documents", (query) => query.eq("organization_id", organizationId).eq("financial_competence", start).neq("status", "accepted")),
    countRows(db, "agent_action_proposals", (query) => query.eq("organization_id", organizationId).eq("status", "pending"))
  ]);
  return { pendingRecords, unclassified, documentsPending, proposalsPending };
}

async function loadUnclassified(db: RubiUserDb, organizationId: string, month: string, limit: number): Promise<ClassifiableRecord[]> {
  const { start, end } = monthBounds(month);
  const result = await db
    .from("financial_records")
    .select("id, transaction_date, description, amount_minor, direction, category, updated_at, status")
    .eq("organization_id", organizationId)
    .gte("transaction_date", start)
    .lt("transaction_date", end)
    .limit(500);
  if (result.error) throw new Error("leitura_lancamentos");
  const rows = (result.data ?? []) as Array<Record<string, unknown>>;
  return rows
    .filter((row) => isUnclassifiedCategory(stringOrNull(row.category)))
    .slice(0, limit)
    .map((row) => ({
      id: String(row.id),
      date: String(row.transaction_date).slice(0, 10),
      description: String(row.description ?? ""),
      amount: Number(row.amount_minor ?? 0) / 100,
      direction: row.direction === "saída" ? "saída" : "entrada",
      category: String(row.category ?? ""),
      updatedAt: String(row.updated_at ?? "")
    }));
}

async function ofxDuplicates(db: RubiUserDb, organizationId: string, month: string) {
  const { start, end } = monthBounds(month);
  const result = await db
    .from("financial_records")
    .select("deduplication_key")
    .eq("organization_id", organizationId)
    .gte("transaction_date", start)
    .lt("transaction_date", end)
    .limit(2000);
  if (result.error) throw new Error("leitura_importacao");
  const rows = (result.data ?? []) as Array<{ deduplication_key?: string | null }>;
  return countDuplicateKeys(rows.map((row) => row.deduplication_key));
}

async function reconciliationStatus(db: RubiUserDb, organizationId: string, month: string) {
  const { start, end } = monthBounds(month);
  const scoped = (status: string) => countRows(db, "financial_records", (query) =>
    query.eq("organization_id", organizationId).eq("status", status).gte("transaction_date", start).lt("transaction_date", end));
  const [pending, reconciled, ignored] = await Promise.all([
    scoped("pendente"),
    scoped("conciliado"),
    scoped("ignorado")
  ]);
  return { pending, reconciled, ignored };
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
  const record = toFinancialRecord(row);
  const [receivables, payables] = await Promise.all([
    db.from("receivable_titles").select("id, document_number, customer_name, amount_minor, due_date, status").eq("organization_id", organizationId).in("status", ["pendente", "parcial"]).limit(200),
    db.from("payable_titles").select("id, document_number, supplier_name, amount_minor, due_date, status").eq("organization_id", organizationId).in("status", ["open", "partially_paid"]).limit(200)
  ]);
  if (receivables.error || payables.error) throw new Error("leitura_titulos");
  const titles = [
    ...((receivables.data ?? []) as Array<Record<string, unknown>>).map((title) => toTitle(title, "entrada", "customer_name")),
    ...((payables.data ?? []) as Array<Record<string, unknown>>).map((title) => toTitle(title, "saída", "supplier_name"))
  ];
  return explainRecordMatch({ record, titles, records: [record] });
}

async function previewClassification(db: RubiUserDb, organizationId: string, month: string, limit: number): Promise<WritePreview> {
  return previewClassifications(await loadUnclassified(db, organizationId, month, limit), limit);
}

async function previewDocuments(db: RubiUserDb, organizationId: string, limit: number): Promise<WritePreview> {
  const titlesResult = await db
    .from("receivable_titles")
    .select("id, document_number, customer_name, amount_minor, due_date, status")
    .eq("organization_id", organizationId)
    .in("status", ["pendente", "parcial"])
    .limit(200);
  const proofsResult = await db
    .from("delivery_proofs")
    .select("id, nfe_number, nfe_key, customer_name, nfe_amount_minor, issue_date, delivery_date, status, receiver_name, receiver_document, proof_file_url")
    .eq("organization_id", organizationId)
    .limit(500);
  if (titlesResult.error || proofsResult.error) throw new Error("leitura_comprovantes");
  const proofs = new Map<string, DeliveryProof>();
  for (const row of (proofsResult.data ?? []) as Array<Record<string, unknown>>) {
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

async function previewSettlement(db: RubiUserDb, organizationId: string, month: string): Promise<WritePreview> {
  const { start, end } = monthBounds(month);
  const recordsResult = await db
    .from("financial_records")
    .select("id, transaction_date, description, amount_minor, direction, category, status")
    .eq("organization_id", organizationId)
    .eq("status", "pendente")
    .gte("transaction_date", start)
    .lt("transaction_date", end)
    .limit(200);
  const titlesResult = await db
    .from("receivable_titles")
    .select("id, document_number, customer_name, amount_minor, due_date, status")
    .eq("organization_id", organizationId)
    .in("status", ["pendente", "parcial"])
    .limit(200);
  if (recordsResult.error || titlesResult.error) throw new Error("leitura_lote");
  const records = ((recordsResult.data ?? []) as Array<Record<string, unknown>>).map(toFinancialRecord);
  const titles = ((titlesResult.data ?? []) as Array<Record<string, unknown>>).map((row) => toTitle(row, "entrada", "customer_name"));
  const pairs = matchFinancialTitlesWithRecords(titles, records)
    .filter((result) => result.status === "matched" && result.record)
    .map((result) => ({ titleId: result.title.id, recordId: result.record!.id }));
  return previewSettlementBatch(pairs);
}

async function applyClassification(db: RubiUserDb, organizationId: string, payload: unknown): Promise<{ summary: string }> {
  const items = readItems(payload);
  let applied = 0;
  for (const item of items) {
    const result = await db.rpc("save_dre_classification", {
      p_organization_id: organizationId,
      p_financial_record_id: item.recordId,
      p_account_code: item.accountCode,
      p_treatment: item.treatment,
      p_confidence: item.confidence,
      p_status: "suggested",
      p_reason: String(item.reason ?? "Sugestão confirmada na Rubi.").slice(0, 2000),
      p_source: "manual",
      p_rule_version: "dre-rules-v1",
      p_allocations: item.allocations ?? []
    });
    if (result.error) throw new Error("classificacao_nao_gravada");
    applied += 1;
  }
  return { summary: `${applied} classificação(ões) gravada(s) na organização da sessão.` };
}

async function currentPreview(db: RubiUserDb, organizationId: string, toolName: string, args: Record<string, unknown>): Promise<WritePreview> {
  if (toolName === "sugerir_classificacao_lancamentos") {
    return previewClassification(db, organizationId, String(args.month), numberArg(args.limit, 20));
  }
  if (toolName === "gerar_lista_cobranca_documentos") {
    return previewDocuments(db, organizationId, numberArg(args.limit, 20));
  }
  if (toolName === "preparar_lote_baixa") {
    return previewSettlement(db, organizationId, String(args.month));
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
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  const result = await db
    .from("audit_events")
    .select("metadata")
    .eq("organization_id", organizationId)
    .eq("event_type", "rubi.llm.usage")
    .gte("occurred_at", start.toISOString())
    .limit(500);
  if (result.error) throw new Error("leitura_limite");
  return ((result.data ?? []) as Array<{ metadata?: { tokens?: unknown } }>)
    .reduce((sum, row) => sum + acceptedUsageTokens(row.metadata?.tokens), 0);
}

async function recordTokens(db: RubiUserDb, organizationId: string, tokens: number): Promise<void> {
  const accepted = acceptedUsageTokens(tokens);
  if (!accepted) return;
  await db.rpc("record_rubi_llm_usage", {
    p_organization_id: organizationId,
    p_tokens: accepted
  });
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

function readItems(payload: unknown): Array<Record<string, unknown>> {
  if (!isRecord(payload) || !Array.isArray(payload.items)) return [];
  return payload.items.filter(isRecord);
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
