/**
 * POST /api/omie/sync-titles { organizationId, mode?: "incremental" | "full" }
 *
 * Registro permanente local: a primeira sincronização (ou mode=full) lê os
 * títulos abertos; as seguintes leem só incluídos/alterados desde o último
 * sucesso, com janela de sobreposição. Sincroniza os títulos do Omie
 * (somente leitura) para
 * payable_titles/receivable_titles da organização, que é o que o motor
 * de conciliação consome. Assim, só o extrato bancário precisa ser
 * importado. Upsert idempotente por deduplication_key omie:<lado>:<id>.
 * Títulos omie_api que saíram da lista de abertos são fechados localmente
 * apenas quando a leitura veio completa.
 *
 * Proveniência + fila única (lote 3): todo modo reivindica o lock no
 * banco (integration_runs "running" único por organização) antes de
 * chamar o Omie — falha fechada sem lock, concorrente recusado nomeado.
 * Títulos gravam integration_records e vinculam via source_extraction_id.
 * Paginação incompleta ou título recusado pelo mapper é falha nomeada:
 * sem evento de sucesso e sem avançar o watermark.
 */
import "server-only";
import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { requireOmieGate } from "@/lib/api/omie-gate";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveStoredOrgOmieCredentials } from "@/lib/erp-credentials-store";
import { recordAuditEvent } from "@/lib/api/audit";
import { readAllRows } from "@/lib/api/read-all";
import { claimOmieSyncLock, finishOmieSyncLock, type OmieLockMode } from "@/lib/api/omie-sync-lock";
import { OmieClientError } from "@/lib/omie/read-only-policy";
import {
  omieCallAccountingSnapshot,
  runWithOmieCallAccounting,
} from "@/lib/omie/read-only-client";
import {
  fetchOmieEnrichment,
  fetchOpenOmieTitles,
  fetchSettledOmieTitles,
  fetchOmieMovements,
  fetchOmieProductsPage,
  fetchOmieProductCostsPage,
  fetchOmiePriceTables,
  fetchOmiePriceTableItemsPage,
  preserveLocalTitleState,
  omiePaginationIncomplete,
  type OmieTitleSide,
  type OmieTitleSyncWindow,
  type SyncedTitleRow,
} from "@/lib/omie/title-sync";
import { captureCoverage, captureSignals } from "@/lib/omie/capture-filters";
import { omieMovementsSourceLabel } from "@/lib/erp-movements-snapshot";
import {
  omieSyncBackoffUntil,
  type OmieSyncAttempt,
} from "@/lib/omie/local-registry-status";
import {
  OMIE_PROVENANCE_ADAPTER_VERSION,
  buildProvenanceEvidence,
  isMissingColumnError,
  provenanceRunStatus,
  upsertFallbackAttempts,
} from "@/lib/omie/extraction-provenance";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function jsonError(status: number, error: string, detail: string) {
  return NextResponse.json({ error, detail }, { status, headers: { "Cache-Control": "no-store" } });
}

const SYNC_COOLDOWN_MS = 60_000;
// Full relê todos os abertos: repetir logo depois de um sync com sucesso
// só consome a Omie. Nesse intervalo, o incremental basta.
const FULL_SYNC_COOLDOWN_MS = 15 * 60_000;
const INCREMENTAL_OVERLAP_MS = 2 * 24 * 60 * 60 * 1000;

function omieDate(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("day")}/${value("month")}/${value("year")}`;
}

async function lastSuccessfulSync(
  admin: ReturnType<typeof createAdminClient>,
  organizationId: string
): Promise<{ occurredAt: Date; watermarkAt: Date } | null> {
  const { data, error } = await admin
    .from("audit_events")
    .select("occurred_at, metadata")
    .eq("organization_id", organizationId)
    .eq("event_type", "integration.omie_titles_synced")
    .order("occurred_at", { ascending: false })
    .limit(20);
  if (error || !data?.length) return null;
  // Watermark só nasce de sucesso completo: evento parcial/incompleto
  // (legado ou futuro) nunca avança a janela do incremental.
  const completeEvent = data.find((event) => {
    const meta = (event.metadata && typeof event.metadata === "object"
      ? event.metadata
      : {}) as Record<string, unknown>;
    return meta.paginationComplete !== false &&
      !(typeof meta.rejectedByMapper === "number" && meta.rejectedByMapper > 0);
  });
  if (!completeEvent?.occurred_at) return null;
  const occurredAt = new Date(String(completeEvent.occurred_at));
  const metadata = (completeEvent.metadata && typeof completeEvent.metadata === "object"
    ? completeEvent.metadata
    : {}) as Record<string, unknown>;
  const watermark = typeof metadata.watermarkAt === "string"
    ? new Date(metadata.watermarkAt)
    : occurredAt;
  return {
    occurredAt,
    watermarkAt: Number.isFinite(watermark.getTime()) ? watermark : occurredAt,
  };
}

async function recentSyncAttempts(
  admin: ReturnType<typeof createAdminClient>,
  organizationId: string
): Promise<OmieSyncAttempt[]> {
  const { data, error } = await admin
    .from("audit_events")
    .select("event_type, occurred_at, metadata")
    .eq("organization_id", organizationId)
    .in("event_type", ["integration.omie_titles_synced", "integration.omie_sync_failed"])
    .order("occurred_at", { ascending: false })
    .limit(10);
  if (error || !data) return [];
  return data.map((event) => {
    const metadata = (event.metadata && typeof event.metadata === "object"
      ? event.metadata
      : {}) as Record<string, unknown>;
    return {
      at: String(event.occurred_at),
      outcome: event.event_type === "integration.omie_titles_synced" ? "success" as const : "failed" as const,
      failureCode: typeof metadata.code === "string" ? metadata.code : null,
      mode: typeof metadata.mode === "string" ? metadata.mode : null,
    };
  });
}

async function hasLocalRegistry(
  admin: ReturnType<typeof createAdminClient>,
  organizationId: string
): Promise<boolean> {
  for (const table of ["payable_titles", "receivable_titles"] as const) {
    const { count, error } = await admin
      .from(table)
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("source_system", "omie_api");
    if (!error && (count ?? 0) > 0) return true;
  }
  return false;
}

async function upsertSide(
  admin: ReturnType<typeof createAdminClient>,
  organizationId: string,
  side: OmieTitleSide,
  rows: SyncedTitleRow[],
  complete: boolean,
  extractionId: string | null = null
) {
  const table = side === "payable" ? "payable_titles" : "receivable_titles";
  const nameColumn = side === "payable" ? "supplier_name" : "customer_name";
  const docColumn = side === "payable" ? "supplier_document" : "customer_doc";
  // Leitura local completa pelo helper único: sem corte silencioso de
  // 1.000 do PostgREST. counterparty_legal_name pode ainda não existir
  // (migration pendente): cai para o select sem ela em vez de quebrar.
  // Componentes da baixa local entram na leitura: sem eles,
  // preserveLocalTitleState não sabe que o quitado com desconto já
  // fechou e o upsert apagava juros/multa/desconto gravados.
  const readExisting = (legalName: boolean, components: boolean) => readAllRows<Record<string, unknown>>((from, to) =>
    admin
      .from(table)
      .select(`deduplication_key, paid_amount_minor, balance_minor, status, category, bank_account, ${nameColumn}, ${docColumn}${legalName ? ", counterparty_legal_name" : ""}${components ? ", settlement_interest_minor, settlement_fine_minor, settlement_discount_minor, settlement_observation" : ""}`)
      .eq("organization_id", organizationId)
      .eq("source_system", "omie_api")
      .order("deduplication_key", { ascending: true })
      .range(from, to) as PromiseLike<{ data: Array<Record<string, unknown>> | null; error: unknown }>
  );
  let existingRows: Array<Record<string, unknown>> | null = null;
  // Migration pendente de um grupo não derruba o outro: tenta sem o
  // grupo nomeado no erro, depois sem os dois.
  for (const [legalName, components] of [[true, true], [false, true], [true, false], [false, false]] as const) {
    try {
      existingRows = (await readExisting(legalName, components)).rows;
      break;
    } catch (error) {
      const message = error instanceof Error ? error.message : String((error as { message?: unknown })?.message ?? "");
      const missingLegal = legalName && /counterparty_legal_name/.test(message);
      const missingComponents = components && /settlement_(interest|fine|discount)_minor|settlement_observation/.test(message);
      if (!missingLegal && !missingComponents) throw new Error(`sync_existing_read_failed:${side}`);
    }
  }
  if (!existingRows) throw new Error(`sync_existing_read_failed:${side}`);
  const preservedRows = preserveLocalTitleState(
    side,
    rows,
    existingRows.map((row) => {
      const record = row as unknown as Record<string, unknown>;
      return {
        deduplication_key: String(record.deduplication_key),
        paid_amount_minor: typeof record.paid_amount_minor === "number" ? record.paid_amount_minor : null,
        balance_minor: typeof record.balance_minor === "number" ? record.balance_minor : null,
        status: typeof record.status === "string" ? record.status : null,
        settlement_interest_minor: typeof record.settlement_interest_minor === "number" ? record.settlement_interest_minor : null,
        settlement_fine_minor: typeof record.settlement_fine_minor === "number" ? record.settlement_fine_minor : null,
        settlement_discount_minor: typeof record.settlement_discount_minor === "number" ? record.settlement_discount_minor : null,
        settlement_observation: typeof record.settlement_observation === "string" ? record.settlement_observation : null,
        counterparty_name: typeof record[nameColumn] === "string" ? record[nameColumn] : null,
        counterparty_legal_name: typeof record.counterparty_legal_name === "string" ? record.counterparty_legal_name : null,
        counterparty_doc: typeof record[docColumn] === "string" ? record[docColumn] : null,
        category: typeof record.category === "string" ? record.category : null,
        bank_account: typeof record.bank_account === "string" ? record.bank_account : null,
      };
    })
  );
  const payload = preservedRows.map((row) => {
    const { counterparty_name, counterparty_doc, installment: _installment, ...rest } = row;
    const common = extractionId ? { ...rest, source_extraction_id: extractionId } : rest;
    return side === "payable"
      ? { ...common, supplier_name: counterparty_name, supplier_document: counterparty_doc, currency: "BRL" }
      : { ...common, customer_name: counterparty_name, customer_doc: counterparty_doc };
  });

  // Migration de source_extraction_id pode ainda não estar aplicada quando
  // este código subir: nesse caso regrava sem o vínculo (sinalizado no
  // resumo do run) em vez de quebrar o sync operacional. Qualquer outro
  // erro continua fatal.
  let sourceExtractionLinked = Boolean(extractionId);
  let returnFieldsLinked = true;
  let legalNameLinked = true;
  for (let i = 0; i < payload.length; i += 500) {
    const chunk = payload.slice(i, i + 500);
    const { error } = await admin
      .from(table)
      .upsert(chunk, { onConflict: "organization_id,deduplication_key" });
    if (!error) continue;
    if (!(isMissingColumnError(error) || /column|schema cache/i.test(error.message ?? ""))) {
      throw new Error(`sync_upsert_failed:${side}:${error.code ?? "unknown"}`);
    }
    // Fallback granular: remove só o grupo da coluna ausente. Sem
    // source_extraction_id, os campos novos continuam gravando.
    let lastError: { code?: string } | null = error;
    let saved = false;
    for (const strip of upsertFallbackAttempts(error)) {
      const stripped = chunk.map((row) => {
        const copy = { ...(row as Record<string, unknown>) };
        for (const column of strip) delete copy[column];
        return copy;
      });
      const { error: retryError } = await admin
        .from(table)
        .upsert(stripped, { onConflict: "organization_id,deduplication_key" });
      if (!retryError) {
        if (strip.includes("source_extraction_id")) sourceExtractionLinked = false;
        if (strip.includes("registration_date")) returnFieldsLinked = false;
        if (strip.includes("counterparty_legal_name")) legalNameLinked = false;
        saved = true;
        break;
      }
      lastError = retryError;
      if (!/column|schema cache/i.test(retryError.message ?? "") && !isMissingColumnError(retryError)) break;
    }
    if (!saved) throw new Error(`sync_upsert_failed:${side}:${lastError?.code ?? "unknown"}`);
  }

  let evidenceRecords = 0;
  if (extractionId) {
    const evidence = buildProvenanceEvidence(organizationId, extractionId, side, rows);
    for (let i = 0; i < evidence.length; i += 500) {
      const { error } = await admin.from("integration_records").insert(evidence.slice(i, i + 500));
      if (error) throw new Error(`sync_evidence_insert_failed:${side}:${error.code ?? "unknown"}`);
    }
    evidenceRecords = evidence.length;
  }

  let closed = 0;
  if (complete) {
    const seen = new Set(rows.map((r) => r.deduplication_key));
    let existing: Array<{ id: string; deduplication_key: string }>;
    try {
      existing = (await readAllRows<{ id: string; deduplication_key: string }>((from, to) =>
        admin
          .from(table)
          .select("id, deduplication_key")
          .eq("organization_id", organizationId)
          .eq("source_system", "omie_api")
          .in("status", side === "payable" ? ["open", "partially_paid"] : ["pendente", "parcial"])
          .order("id", { ascending: true })
          .range(from, to) as PromiseLike<{ data: Array<{ id: string; deduplication_key: string }> | null; error: unknown }>
      )).rows;
    } catch {
      throw new Error(`sync_stale_read_failed:${side}`);
    }
    const staleIds = existing
      .filter((row) => !seen.has(String(row.deduplication_key)))
      .map((row) => row.id);
    for (let i = 0; i < staleIds.length; i += 500) {
      const { error: updateError } = await admin
        .from(table)
        .update({
          status: side === "payable" ? "paid" : "baixado",
          balance_minor: 0,
          notes: "Fechado na sincronização Omie: não consta mais em aberto.",
        })
        .in("id", staleIds.slice(i, i + 500));
      if (updateError) throw new Error(`sync_stale_close_failed:${side}`);
    }
    closed = staleIds.length;
  }
  return { synced: rows.length, closed, evidenceRecords, sourceExtractionLinked, returnFieldsLinked, legalNameLinked };
}

async function handleSyncPost(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return jsonError(403, "origin_forbidden", "Origem não autorizada.");
  }
  const body = await request.json().catch(() => null);
  const organizationId = String(body?.organizationId ?? "");
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin", "operator"], "reconciliation");
  if (!guard.ok) return guard.response;
  const gate = await requireOmieGate(guard.ctx, organizationId);
  if (gate) return gate;

  let credentials: Awaited<ReturnType<typeof resolveStoredOrgOmieCredentials>>;
  try {
    credentials = await resolveStoredOrgOmieCredentials(organizationId);
  } catch {
    return jsonError(503, "omie_credentials_unavailable", "Não foi possível acessar as credenciais Omie deste workspace.");
  }
  if (!credentials) {
    return jsonError(503, "omie_credentials_not_configured", "Configure e valide as credenciais Omie em Governança & Identidade → Integrações ERP.");
  }

  const syncStartedAt = new Date();
  const admin = createAdminClient();
  let extractionId: string | null = null;
  let lockRunId: string | null = null;
  const finishLock = async (
    status: "succeeded" | "partial" | "failed",
    summary: Record<string, unknown> = {}
  ) => {
    if (!lockRunId) return;
    const runId = lockRunId;
    lockRunId = null;
    await finishOmieSyncLock(admin, { organizationId, runId, status, summary });
  };
  try {
    const lastSync = await lastSuccessfulSync(admin, organizationId);
    // Histórico em blocos: cada bloco grava auditoria e o cooldown mataria
    // o bloco seguinte. Cooldown vale para sync normal, não para history.
    if (!["history", "products", "movements", "products-costs", "products-price-tables", "products-prices"].includes(body?.mode) && lastSync && syncStartedAt.getTime() - lastSync.occurredAt.getTime() < SYNC_COOLDOWN_MS) {
      return jsonError(
        429,
        "omie_sync_cooldown",
        "Sincronização Omie feita há menos de 1 minuto. O registro local já está atualizado; aguarde para sincronizar de novo."
      );
    }
    // Backoff de rate limit: tentativa limitada espera (1min, 2min, 4min…)
    // antes de chamar a Omie de novo, em qualquer modo.
    const backoffUntil = omieSyncBackoffUntil(
      await recentSyncAttempts(admin, organizationId),
      syncStartedAt
    );
    if (backoffUntil) {
      return jsonError(
        429,
        "omie_rate_limited",
        `A Omie limitou o consumo na última sincronização. O registro local continua válido; tente sincronizar as alterações após ${backoffUntil.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}.`
      );
    }
    if (body?.mode === "full" && lastSync && syncStartedAt.getTime() - lastSync.occurredAt.getTime() < FULL_SYNC_COOLDOWN_MS) {
      return jsonError(
        429,
        "omie_sync_cooldown",
        "Sincronização completa feita há pouco. O registro local já está atualizado; use Sincronizar alterações para trazer só o que mudou."
      );
    }
    // Valida entradas antes de reivindicar o lock: recusa de payload não
    // segura a fila nem chama o Omie.
    if (body?.mode === "history") {
      const periodCheck = {
        de: String(body?.from ?? "01/11/2026"),
        ate: String(body?.to ?? "31/12/2026"),
      };
      if (!/^\d{2}\/\d{2}\/\d{4}$/.test(periodCheck.de) || !/^\d{2}\/\d{2}\/\d{4}$/.test(periodCheck.ate)) {
        return jsonError(400, "invalid_period", "Período do histórico deve ser dd/mm/aaaa.");
      }
    }
    if (body?.mode === "products-costs" && typeof body?.snapshotId !== "string") {
      return jsonError(400, "snapshot_required", "Sincronize os produtos antes do custo.");
    }
    if (body?.mode === "products-prices" &&
        (typeof body?.snapshotId !== "string" || !String(body?.tableCode ?? "").trim() || !String(body?.tableName ?? "").trim())) {
      return jsonError(400, "price_table_required", "Sincronize os produtos e informe a tabela de preço.");
    }
    // Fila única no banco cobrindo TODOS os modos desta rota: claim
    // atômico antes da primeira chamada ao Omie; concorrente (outra
    // instância inclusive) recebe 409 nomeado, sem dobrar consumo.
    const lockMode: OmieLockMode = (
      ["history", "movements", "products", "products-costs", "products-price-tables", "products-prices", "full"].includes(body?.mode)
        ? body.mode
        : "incremental"
    ) as OmieLockMode;
    const claim = await claimOmieSyncLock(admin, {
      organizationId,
      mode: lockMode,
      actorId: guard.ctx.userId,
      adapterVersion: OMIE_PROVENANCE_ADAPTER_VERSION,
      summary: { extraction_type: lockMode === "incremental" || lockMode === "full" ? "open_titles" : lockMode, requested_by: guard.ctx.userId },
    });
    if (!claim.ok) return jsonError(claim.status, claim.error, claim.detail);
    lockRunId = claim.runId;
    extractionId = claim.runId;
    if (body?.mode === "history") {
      const period = {
        de: String(body?.from ?? "01/11/2026"),
        ate: String(body?.to ?? "31/12/2026"),
      };
      if (!/^\d{2}\/\d{2}\/\d{4}$/.test(period.de) || !/^\d{2}\/\d{2}\/\d{4}$/.test(period.ate)) {
        return jsonError(400, "invalid_period", "Período do histórico deve ser dd/mm/aaaa.");
      }
      const enrichment = await fetchOmieEnrichment(credentials);
      // Histórico completo (milhares de títulos, dezenas de páginas Omie)
      // estoura o teto de 60s da rota numa chamada só e a plataforma devolve
      // timeout sem JSON. O cliente pede em blocos lado x mês; sem "side",
      // mantém o comportamento antigo de sincronizar os dois lados.
      const side = body?.side === "payable" || body?.side === "receivable" ? body.side : null;
      const empty = { rows: [], reportedTotal: 0, complete: true, rejectedByMapper: 0, settlementCoverage: null };
      const payables = side === "receivable" ? empty : await fetchSettledOmieTitles(credentials, organizationId, "payable", period, enrichment.counterpartyNames, undefined, enrichment);
      const receivables = side === "payable" ? empty : await fetchSettledOmieTitles(credentials, organizationId, "receivable", period, enrichment.counterpartyNames, undefined, enrichment);
      const historyRejected = payables.rejectedByMapper + receivables.rejectedByMapper;
      if (historyRejected > 0 || !payables.complete || !receivables.complete) {
        throw omiePaginationIncomplete(`histórico liquidado: ${historyRejected} título(s) recusado(s) pelo mapper`);
      }
      const payableResult = side === "receivable" ? { synced: 0, closed: 0 } : await upsertSide(admin, organizationId, "payable", payables.rows, false);
      const receivableResult = side === "payable" ? { synced: 0, closed: 0 } : await upsertSide(admin, organizationId, "receivable", receivables.rows, false);
      await recordAuditEvent({
        organizationId,
        actorId: guard.ctx.userId,
        actorEmail: guard.ctx.userEmail,
        eventType: "integration.omie_settled_history_synced",
        entityType: "organization_erp_credentials",
        entityId: `${organizationId}:omie`,
        metadata: { omieCalls: omieCallAccountingSnapshot(), period, side, payables: payableResult, receivables: receivableResult,
          captureSignals: captureSignals([...payables.rows, ...receivables.rows]),
          captureCoverage: captureCoverage(), settlementCoverage: { payables: payables.settlementCoverage, receivables: receivables.settlementCoverage } },
      });
      await finishLock("succeeded", { extraction_type: "settled_history", period, side });
      return NextResponse.json(
        {
          ok: true,
          mode: "history",
          period,
          payables: { ...payableResult, reportedTotal: payables.reportedTotal, complete: payables.complete, settlementCoverage: payables.settlementCoverage },
          receivables: { ...receivableResult, reportedTotal: receivables.reportedTotal, complete: receivables.complete, settlementCoverage: receivables.settlementCoverage },
          captureSignals: captureSignals([...payables.rows, ...receivables.rows]),
          captureCoverage: captureCoverage(),
          syncedAt: syncStartedAt.toISOString(),
        },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }
    if (body?.mode === "movements") {
      const from = String(body?.from ?? "01/11/2026");
      const to = String(body?.to ?? "31/12/2026");
      const movements = await fetchOmieMovements(credentials, from, to);
      const { data: snapshot, error: snapError } = await admin.from("erp_snapshots")
        .insert({ organization_id: organizationId, source_label: omieMovementsSourceLabel(from, to), record_count: movements.length, created_by: guard.ctx.userId })
        .select("id").single();
      if (snapError || !snapshot) throw new Error(`sync_movements_snapshot_${snapError?.code ?? "unknown"}`);
      for (let i = 0; i < movements.length; i += 500) {
        const { error } = await admin.from("erp_movements").insert(movements.slice(i, i + 500).map((m) => ({ organization_id: organizationId, snapshot_id: snapshot.id, ...m })));
        if (error) throw new Error(`sync_movements_insert_${error.code}`);
      }
      await recordAuditEvent({ organizationId, actorId: guard.ctx.userId, actorEmail: guard.ctx.userEmail, eventType: "integration.omie_movements_synced", entityType: "organization_erp_credentials", entityId: `${organizationId}:omie`, metadata: { omieCalls: omieCallAccountingSnapshot(), from, to, count: movements.length } });
      await finishLock("succeeded", { extraction_type: "movements", count: movements.length });
      return NextResponse.json({ ok: true, mode: "movements", count: movements.length, syncedAt: syncStartedAt.toISOString() }, { status: 200, headers: { "Cache-Control": "no-store" } });
    }
    if (body?.mode === "products") {
      // Catálogo em blocos página a página (como o histórico): loop
      // sequencial de até 50 páginas estourava o teto da rota (504).
      const page = Math.max(1, Math.floor(Number(body?.page ?? 1)) || 1);
      const result = await fetchOmieProductsPage(credentials, page);
      let snapshotId = typeof body?.snapshotId === "string" ? body.snapshotId : null;
      if (!snapshotId) {
        const { data: snapshot, error: snapError } = await admin.from("erp_snapshots")
          .insert({ organization_id: organizationId, source_label: "Omie produtos", record_count: result.totalRecords, created_by: guard.ctx.userId })
          .select("id").single();
        if (snapError || !snapshot) throw new Error(`sync_products_snapshot_${snapError?.code ?? "unknown"}`);
        snapshotId = snapshot.id;
      }
      if (result.rows.length) {
        const { error } = await admin.from("erp_products").insert(result.rows.map((m) => ({ organization_id: organizationId, snapshot_id: snapshotId, ...m })));
        if (error) throw new Error(`sync_products_insert_${error.code}`);
      }
      if (result.rows.length === 0 && page < result.totalPages) {
        throw omiePaginationIncomplete(`produtos Omie: página ${page} vazia de ${result.totalPages}`);
      }
      const done = page >= result.totalPages;
      if (done) {
        await recordAuditEvent({ organizationId, actorId: guard.ctx.userId, actorEmail: guard.ctx.userEmail, eventType: "integration.omie_products_synced", entityType: "organization_erp_credentials", entityId: `${organizationId}:omie`, metadata: { omieCalls: omieCallAccountingSnapshot(), count: result.totalRecords, pages: result.totalPages, snapshotId } });
      }
      await finishLock("succeeded", { extraction_type: "products", page, totalPages: result.totalPages, done });
      return NextResponse.json({ ok: true, mode: "products", page, totalPages: result.totalPages, totalRecords: result.totalRecords, count: result.rows.length, snapshotId, done, syncedAt: syncStartedAt.toISOString() }, { status: 200, headers: { "Cache-Control": "no-store" } });
    }
    if (body?.mode === "products-costs") {
      const page = Math.max(1, Math.floor(Number(body?.page ?? 1)) || 1);
      const snapshotId = typeof body?.snapshotId === "string" ? body.snapshotId : null;
      if (!snapshotId) return jsonError(400, "snapshot_required", "Sincronize os produtos antes do custo.");
      const result = await fetchOmieProductCostsPage(credentials, page, omieDate(syncStartedAt));
      let updated = 0, withCost = 0;
      for (const row of result.rows) {
        const { data, error } = await admin.from("erp_products")
          .update({ cost_cmc_minor: row.cost_cmc_minor, last_purchase_minor: row.last_purchase_minor, stock_balance: row.stock_balance, cost_synced_at: syncStartedAt.toISOString() })
          .eq("organization_id", organizationId).eq("snapshot_id", snapshotId).eq("omie_code", row.omie_code).select("id");
        if (error) throw new Error(`sync_product_costs_update_${error.code ?? "unknown"}`);
        if (data?.length) { updated += data.length; if (row.cost_cmc_minor || row.last_purchase_minor) withCost += data.length; }
      }
      if (result.rows.length === 0 && page < result.totalPages) {
        throw omiePaginationIncomplete(`custo de produtos Omie: página ${page} vazia de ${result.totalPages}`);
      }
      const done = page >= result.totalPages;
      if (done) await recordAuditEvent({ organizationId, actorId: guard.ctx.userId, actorEmail: guard.ctx.userEmail, eventType: "integration.omie_product_costs_synced", entityType: "organization_erp_credentials", entityId: `${organizationId}:omie`, metadata: { omieCalls: omieCallAccountingSnapshot(), snapshotId, totalRecords: result.totalRecords, pages: result.totalPages } });
      await finishLock("succeeded", { extraction_type: "products-costs", page, totalPages: result.totalPages, done });
      return NextResponse.json({ ok: true, mode: "products-costs", page, totalPages: result.totalPages, totalRecords: result.totalRecords, count: result.rows.length, updated, withCost, snapshotId, done, syncedAt: syncStartedAt.toISOString() }, { status: 200, headers: { "Cache-Control": "no-store" } });
    }
    if (body?.mode === "products-price-tables") {
      // Dentro da fila do sync, mas sem persistir: a consulta só sai com
      // trilha fail-closed antes e desfecho auditado com contabilidade
      // (antes chamava e não auditava — porta lateral do lote 2).
      const { error: auditStartError } = await admin.from("audit_events").insert({
        organization_id: organizationId,
        actor_id: guard.ctx.userId,
        event_type: "integration.omie_price_tables_started",
        entity_type: "organization_erp_credentials",
        entity_id: `${organizationId}:omie`,
        actor_kind: "user",
        metadata: { operation: "ListarTabelasPreco", actorEmail: guard.ctx.userEmail },
      });
      if (auditStartError) {
        await finishLock("failed", { failure_code: "omie_call_audit_unavailable" });
        return jsonError(503, "omie_call_audit_unavailable", "Não foi possível gravar a auditoria da consulta. Nenhuma consulta foi enviada ao Omie.");
      }
      const tables = await fetchOmiePriceTables(credentials);
      const { error: auditOutcomeError } = await admin.from("audit_events").insert({
        organization_id: organizationId,
        actor_id: guard.ctx.userId,
        event_type: "integration.omie_price_tables_listed",
        entity_type: "organization_erp_credentials",
        entity_id: `${organizationId}:omie`,
        actor_kind: "user",
        metadata: {
          operation: "ListarTabelasPreco",
          omieCalls: omieCallAccountingSnapshot(),
          count: tables.length,
          tables: tables.map((t) => ({ code: t.table_code, name: t.table_name, active: t.active })),
          actorEmail: guard.ctx.userEmail,
        },
      });
      if (auditOutcomeError) {
        await finishLock("failed", { failure_code: "omie_call_audit_unavailable" });
        return jsonError(503, "omie_call_audit_unavailable", "A consulta respondeu, mas a auditoria do desfecho falhou; as tabelas não foram entregues.");
      }
      await finishLock("succeeded", { extraction_type: "products-price-tables", count: tables.length });
      return NextResponse.json({ ok: true, mode: "products-price-tables", tables: tables.map((t) => ({ code: t.table_code, name: t.table_name, active: t.active })), syncedAt: syncStartedAt.toISOString() }, { status: 200, headers: { "Cache-Control": "no-store" } });
    }
    if (body?.mode === "products-prices") {
      const page = Math.max(1, Math.floor(Number(body?.page ?? 1)) || 1);
      const snapshotId = typeof body?.snapshotId === "string" ? body.snapshotId : null;
      const tableCode = typeof body?.tableCode === "string" ? body.tableCode.trim() : "";
      const tableName = typeof body?.tableName === "string" ? body.tableName.trim() : "";
      if (!snapshotId || !tableCode || !tableName) return jsonError(400, "price_table_required", "Sincronize os produtos e informe a tabela de preço.");
      const result = await fetchOmiePriceTableItemsPage(credentials, { table_code: tableCode, table_name: tableName, active: body?.tableActive !== false }, page);
      if (result.rows.length) {
        const { error } = await admin.from("erp_product_prices")
          .upsert(result.rows.map((m) => ({ organization_id: organizationId, snapshot_id: snapshotId, ...m })), { onConflict: "organization_id,snapshot_id,table_code,omie_code" });
        if (error) throw new Error(`sync_product_prices_insert_${error.code ?? "unknown"}`);
      }
      if (result.rows.length === 0 && page < result.totalPages) {
        throw omiePaginationIncomplete(`preços da tabela ${tableName}: página ${page} vazia de ${result.totalPages}`);
      }
      const done = page >= result.totalPages;
      if (done) await recordAuditEvent({ organizationId, actorId: guard.ctx.userId, actorEmail: guard.ctx.userEmail, eventType: "integration.omie_product_prices_synced", entityType: "organization_erp_credentials", entityId: `${organizationId}:omie`, metadata: { omieCalls: omieCallAccountingSnapshot(), snapshotId, tableCode, tableName, totalRecords: result.totalRecords, pages: result.totalPages } });
      await finishLock("succeeded", { extraction_type: "products-prices", page, totalPages: result.totalPages, done, tableCode });
      return NextResponse.json({ ok: true, mode: "products-prices", page, totalPages: result.totalPages, totalRecords: result.totalRecords, count: result.rows.length, tableCode, snapshotId, done, syncedAt: syncStartedAt.toISOString() }, { status: 200, headers: { "Cache-Control": "no-store" } });
    }
    const requestedFull = body?.mode === "full";
    const window: OmieTitleSyncWindow | null = !requestedFull && lastSync &&
      await hasLocalRegistry(admin, organizationId)
      ? {
          changedFrom: omieDate(new Date(lastSync.watermarkAt.getTime() - INCREMENTAL_OVERLAP_MS)),
          changedTo: omieDate(new Date(syncStartedAt.getTime() + 24 * 60 * 60 * 1000)),
        }
      : null;
    const mode = window ? "incremental" : "full";
    // O run do lock no banco é a trilha de proveniência dos títulos:
    // reivindicado antes de qualquer chamada ao Omie (falha fechada).
    const enrichment = await fetchOmieEnrichment(credentials);
    const payables = await fetchOpenOmieTitles(credentials, organizationId, "payable", enrichment.counterpartyNames, undefined, enrichment, window);
    const receivables = await fetchOpenOmieTitles(credentials, organizationId, "receivable", enrichment.counterpartyNames, undefined, enrichment, window);
    const payableResult = await upsertSide(admin, organizationId, "payable", payables.rows, payables.complete, extractionId);
    const receivableResult = await upsertSide(admin, organizationId, "receivable", receivables.rows, receivables.complete, extractionId);

    const rejectedByMapper = payables.rejectedByMapper + receivables.rejectedByMapper;
    const paginationComplete = payables.paginationComplete && receivables.paginationComplete;
    if (!paginationComplete || rejectedByMapper > 0) {
      // Incompleto é falha nomeada: sem evento de sucesso, sem watermark
      // novo. O que entrou é idempotente; corrigir no Omie e resincronizar
      // retoma da mesma janela.
      throw omiePaginationIncomplete(
        `${rejectedByMapper} título(s) recusado(s) pelo mapper (sem id, vencimento ou valor)`
      );
    }
    const complete = payables.complete && receivables.complete;
    const extractionStatus = provenanceRunStatus(paginationComplete);
    const summary = {
      extraction_type: "open_titles",
      sync_mode: mode,
      window,
      endpoints: ["financas/contapagar.ListarContasPagar", "financas/contareceber.ListarContasReceber"],
      payables: { ...payableResult, reportedTotal: payables.reportedTotal, pagesFetched: payables.pagesFetched, complete: payables.complete },
      receivables: { ...receivableResult, reportedTotal: receivables.reportedTotal, pagesFetched: receivables.pagesFetched, complete: receivables.complete },
      records_received: payables.reportedTotal + receivables.reportedTotal,
      records_normalized: payables.rows.length + receivables.rows.length,
      records_rejected_by_mapper: rejectedByMapper,
      pagination_complete: paginationComplete,
      source_extraction_linked: payableResult.sourceExtractionLinked && receivableResult.sourceExtractionLinked,
      legal_name_linked: payableResult.legalNameLinked && receivableResult.legalNameLinked,
    };
    await finishLock(extractionStatus, summary);

    await recordAuditEvent({
      organizationId,
      actorId: guard.ctx.userId,
      actorEmail: guard.ctx.userEmail,
      eventType: "integration.omie_titles_synced",
      entityType: "organization_erp_credentials",
      entityId: `${organizationId}:omie`,
      metadata: {
        omieCalls: omieCallAccountingSnapshot(),
        mode,
        window,
        extractionId,
        extractionStatus,
        watermarkAt: syncStartedAt.toISOString(),
        payables: { ...payableResult, coverage: payables.coverage },
        receivables: { ...receivableResult, coverage: receivables.coverage },
        captureSignals: captureSignals([...payables.rows, ...receivables.rows]),
        captureCoverage: captureCoverage(),
        complete,
        paginationComplete,
        rejectedByMapper,
      },
    });

    return NextResponse.json(
      {
        ok: true,
        mode,
        window,
        extractionId,
        extractionStatus,
        payables: { ...payableResult, reportedTotal: payables.reportedTotal, complete: payables.complete, coverage: payables.coverage },
        receivables: { ...receivableResult, reportedTotal: receivables.reportedTotal, complete: receivables.complete, coverage: receivables.coverage },
        captureSignals: captureSignals([...payables.rows, ...receivables.rows]),
        captureCoverage: captureCoverage(),
        syncedAt: syncStartedAt.toISOString(),
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    const code = error instanceof OmieClientError ? error.code : "unknown";
    // Fecha o lock como failed: título já gravado não é desfeito, mas a
    // fila não fica presa e nenhum sucesso/watermark é gravado.
    await finishLock("failed", {
      failure_code: code,
      failure_detail: error instanceof Error ? error.message.slice(0, 300) : "unknown",
    });
    await recordAuditEvent({
      organizationId,
      actorId: guard.ctx.userId,
      actorEmail: guard.ctx.userEmail,
      eventType: "integration.omie_sync_failed",
      entityType: "organization_erp_credentials",
      entityId: `${organizationId}:omie`,
      metadata: { omieCalls: omieCallAccountingSnapshot(), code, mode: typeof body?.mode === "string" ? body.mode : "incremental" },
    });
    console.error(JSON.stringify({ event: "omie_title_sync_failed", organizationId, code, message: error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300) }));
    const detail = error instanceof OmieClientError
      ? error.message
      : error instanceof Error && error.message.startsWith("sync_")
        ? `Falha ao gravar títulos sincronizados (${error.message}).`
        : `Não foi possível sincronizar os títulos do Omie agora (${error instanceof Error ? error.message.slice(0, 200) : "erro desconhecido"}).`;
    return jsonError(code === "omie_rate_limited" ? 429 : 502, code === "unknown" ? "omie_title_sync_failed" : code, detail);
  }
}

/**
 * Fila única por organização no banco (claim_omie_sync_run + índice
 * único parcial), com contabilidade de chamadas do início ao fim.
 * Pedido concorrente recebe 409 nomeado em vez de dobrar o consumo.
 */
export async function POST(request: Request) {
  return runWithOmieCallAccounting(() => handleSyncPost(request));
}
