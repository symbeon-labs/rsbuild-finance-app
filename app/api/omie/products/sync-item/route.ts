/**
 * POST /api/omie/products/sync-item { organizationId, omieCode, tableCode? }
 *
 * Sync de item único da Precificação (pedido JX 2026-12-29): sincroniza
 * apenas o produto escolhido com o Omie, somente leitura — 1 chamada de
 * produto (ConsultarProduto, que já traz tabelas_preco da tabela
 * selecionada na tela) + 1 de custo (ListarPosEstoque com
 * lista_produtos). Correção 2026-12-30: nCodProd solto retornava
 * omie_error e 7 tabelas gastavam 9 chamadas; agora são 2, com erro
 * sanitizado por camada e cooldown por item. Camada não confirmada
 * preserva o dado local e é nomeada na resposta.
 *
 * Contrato replicado do sync-titles: guard owner/admin/operator, gate
 * Omie, credenciais do workspace, fila única (processo + integration_runs
 * running 10min), backoff de rate limit, auditoria fail-closed antes da
 * chamada e desfecho com omieCalls. Nunca escreve no Omie, nunca cria
 * snapshot novo: atualiza a linha do item no snapshot mais recente.
 */
import "server-only";
import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { requireOmieGate } from "@/lib/api/omie-gate";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveStoredOrgOmieCredentials } from "@/lib/erp-credentials-store";
import { OmieClientError } from "@/lib/omie/read-only-policy";
import {
  omieCallAccountingSnapshot,
  runWithOmieCallAccounting,
} from "@/lib/omie/read-only-client";
import {
  fetchOmieProductCostSingle,
  fetchOmieProductPriceSingle,
  fetchOmieProductSingle,
  marginSignal,
  sanitizeOmieErrorDetail,
  type SinglePriceResult,
  type SinglePriceTableRef,
} from "@/lib/omie/product-single-sync";
import { PRODUCTS_SNAPSHOT_LABEL } from "@/lib/omie-products-registry";
import {
  omieSyncBackoffUntil,
  type OmieSyncAttempt,
} from "@/lib/omie/local-registry-status";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Cooldown por item: repetição imediata não gasta chamada Omie. */
const ITEM_COOLDOWN_MS = 60_000;

function jsonError(status: number, error: string, detail: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json(
    { error, detail, ...extra },
    { status, headers: { "Cache-Control": "no-store" } }
  );
}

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

type Admin = ReturnType<typeof createAdminClient>;

/** Tentativas recentes para o backoff: mesmo contrato do sync-titles,
 * incluindo o desfecho deste sync de item (sucesso quebra a cadeia;
 * falha omie_rate_limited alimenta o backoff dos dois syncs). */
async function recentSyncAttempts(admin: Admin, organizationId: string): Promise<OmieSyncAttempt[]> {
  const { data, error } = await admin
    .from("audit_events")
    .select("event_type, occurred_at, metadata")
    .eq("organization_id", organizationId)
    .in("event_type", [
      "integration.omie_titles_synced",
      "integration.omie_product_item_synced",
      "integration.omie_sync_failed",
    ])
    .order("occurred_at", { ascending: false })
    .limit(10);
  if (error || !data) return [];
  return data.map((event) => {
    const metadata = (event.metadata && typeof event.metadata === "object"
      ? event.metadata
      : {}) as Record<string, unknown>;
    return {
      at: String(event.occurred_at),
      outcome: event.event_type === "integration.omie_sync_failed" ? "failed" as const : "success" as const,
      failureCode: typeof metadata.code === "string" ? metadata.code : null,
      mode: typeof metadata.mode === "string" ? metadata.mode : null,
    };
  });
}

type LocalProduct = {
  description: string;
  unit_price_minor: number;
  unit: string | null;
  ncm: string | null;
  ean: string | null;
  family_code: string | null;
  family_name: string | null;
  cost_cmc_minor: number | null;
  last_purchase_minor: number | null;
  stock_balance: number | null;
};

function itemView(row: LocalProduct, tablePrices: Array<{ tableCode: string; tableName: string; priceMinor: number }>) {
  const { marginPercent, signal } = marginSignal(row.unit_price_minor, row.cost_cmc_minor);
  return {
    description: row.description,
    unitPriceMinor: row.unit_price_minor,
    unit: row.unit,
    ncm: row.ncm,
    ean: row.ean,
    familyCode: row.family_code,
    familyName: row.family_name,
    costCmcMinor: row.cost_cmc_minor,
    lastPurchaseMinor: row.last_purchase_minor,
    marginPercent,
    signal,
    tablePrices,
  };
}

async function handleSyncItemPost(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return jsonError(403, "origin_forbidden", "Origem não autorizada.");
  }
  const body = await request.json().catch(() => null);
  const organizationId = String(body?.organizationId ?? "");
  const omieCode = String(body?.omieCode ?? "").trim().slice(0, 120);
  const selectedTableCode = String(body?.tableCode ?? "").trim().slice(0, 60);
  if (!omieCode) {
    return jsonError(400, "omie_code_required", "Informe o código do item para sincronizar.");
  }
  // Precificação é módulo de Finanças (mesma capacidade da leitura local);
  // papel de escrita exigido como nos demais syncs Omie.
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin", "operator"], "finance");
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

  // Snapshot mais recente + linha local do item ANTES de gastar chamada
  // Omie: item fora do registro é erro nomeado, sem snapshot novo.
  const { data: snapshotRow, error: snapshotError } = await admin
    .from("erp_snapshots")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("source_label", PRODUCTS_SNAPSHOT_LABEL)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (snapshotError) {
    return jsonError(502, "products_registry_read_failed", "Não foi possível ler o registro local de produtos.");
  }
  let snapshotId = snapshotRow?.id ? String(snapshotRow.id) : null;
  if (!snapshotId) {
    const { data: latest, error } = await admin
      .from("erp_products")
      .select("snapshot_id")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) {
      return jsonError(502, "products_registry_read_failed", "Não foi possível ler o registro local de produtos.");
    }
    snapshotId = latest?.snapshot_id ? String(latest.snapshot_id) : null;
  }
  if (!snapshotId) {
    return jsonError(404, "products_snapshot_absent", "Nenhum produto no registro local. Sincronize os produtos do Omie antes de sincronizar um item.");
  }
  const { data: localRow, error: localError } = await admin
    .from("erp_products")
    .select("description, unit_price_minor, unit, ncm, ean, family_code, family_name, cost_cmc_minor, last_purchase_minor, stock_balance")
    .eq("organization_id", organizationId)
    .eq("snapshot_id", snapshotId)
    .eq("omie_code", omieCode)
    .maybeSingle();
  if (localError) {
    return jsonError(502, "products_registry_read_failed", "Não foi possível ler o item no registro local.");
  }
  if (!localRow) {
    return jsonError(404, "product_not_in_local_registry", `Item ${omieCode} não está no snapshot mais recente do registro local; nada foi consultado no Omie.`);
  }
  const before: LocalProduct = {
    description: String(localRow.description ?? ""),
    unit_price_minor: Number(localRow.unit_price_minor ?? 0),
    unit: localRow.unit ?? null,
    ncm: localRow.ncm ?? null,
    ean: localRow.ean ?? null,
    family_code: localRow.family_code ?? null,
    family_name: localRow.family_name ?? null,
    cost_cmc_minor: localRow.cost_cmc_minor == null ? null : Number(localRow.cost_cmc_minor),
    last_purchase_minor: localRow.last_purchase_minor == null ? null : Number(localRow.last_purchase_minor),
    stock_balance: localRow.stock_balance == null ? null : Number(localRow.stock_balance),
  };

  // Tabelas ativas conhecidas do snapshot local (sem chamar o Omie para
  // listar tabelas: o consumo fica 1 + 1 + nº de tabelas).
  const tablesByCode = new Map<string, SinglePriceTableRef>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin
      .from("erp_product_prices")
      .select("table_code, table_name")
      .eq("organization_id", organizationId)
      .eq("snapshot_id", snapshotId)
      .eq("table_active", true)
      .range(from, from + 999);
    if (error) {
      return jsonError(502, "products_registry_read_failed", "Não foi possível ler as tabelas de preço do registro local.");
    }
    for (const row of data ?? []) {
      const code = String(row.table_code);
      if (!tablesByCode.has(code)) {
        tablesByCode.set(code, { table_code: code, table_name: String(row.table_name), table_active: true });
      }
    }
    if (!data || data.length < 1000) break;
  }
  const { data: itemPriceRows, error: itemPriceError } = await admin
    .from("erp_product_prices")
    .select("table_code, table_name, price_minor")
    .eq("organization_id", organizationId)
    .eq("snapshot_id", snapshotId)
    .eq("table_active", true)
    .eq("omie_code", omieCode);
  if (itemPriceError) {
    return jsonError(502, "products_registry_read_failed", "Não foi possível ler os preços do item no registro local.");
  }
  const beforeTablePrices = (itemPriceRows ?? []).map((row) => ({
    tableCode: String(row.table_code),
    tableName: String(row.table_name),
    priceMinor: Number(row.price_minor),
  }));
  const knownTables = [...tablesByCode.values()].sort((a, b) => a.table_name.localeCompare(b.table_name, "pt-BR"));
  const selectedTable = selectedTableCode ? tablesByCode.get(selectedTableCode) ?? null : null;
  if (selectedTableCode && !selectedTable) {
    return jsonError(400, "price_table_not_in_local_registry", "A tabela selecionada não está ativa no registro local; nada foi consultado no Omie.");
  }

  // Cooldown por item: sync do mesmo item há menos de 60s não gasta
  // chamada Omie nova; a tela nomeia quando pode repetir.
  const { data: recentItemEvents } = await admin
    .from("audit_events")
    .select("event_type, occurred_at, metadata")
    .eq("organization_id", organizationId)
    .in("event_type", ["integration.omie_product_item_synced", "integration.omie_sync_failed"])
    .order("occurred_at", { ascending: false })
    .limit(20);
  const lastItemSync = (recentItemEvents ?? []).find((event) => {
    const metadata = (event.metadata && typeof event.metadata === "object" ? event.metadata : {}) as Record<string, unknown>;
    return metadata.mode === "product-item" && metadata.omieCode === omieCode;
  });
  if (lastItemSync) {
    const elapsed = syncStartedAt.getTime() - new Date(String(lastItemSync.occurred_at)).getTime();
    if (Number.isFinite(elapsed) && elapsed >= 0 && elapsed < ITEM_COOLDOWN_MS) {
      const retryAt = new Date(syncStartedAt.getTime() + (ITEM_COOLDOWN_MS - elapsed));
      return jsonError(429, "omie_product_item_cooldown", `Item sincronizado há pouco. Aguarde até ${retryAt.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", second: "2-digit" })} para sincronizar de novo; nenhuma chamada foi enviada ao Omie.`);
    }
  }

  // Fila única também entre instâncias: run Omie ainda "running"
  // (últimos 10min) segura qualquer novo sync deste workspace.
  const { data: runningRun } = await admin
    .from("integration_runs")
    .select("id, started_at")
    .eq("organization_id", organizationId)
    .eq("target_system", "omie")
    .eq("status", "running")
    .gte("started_at", new Date(syncStartedAt.getTime() - 10 * 60_000).toISOString())
    .limit(1)
    .maybeSingle();
  if (runningRun) {
    return jsonError(409, "omie_sync_in_progress", "Já há uma sincronização Omie em andamento neste workspace. Aguarde ela concluir; o registro local segue válido.");
  }
  // Backoff de rate limit, como no sync-titles.
  const backoffUntil = omieSyncBackoffUntil(await recentSyncAttempts(admin, organizationId), syncStartedAt);
  if (backoffUntil) {
    return jsonError(
      429,
      "omie_rate_limited",
      `A Omie limitou o consumo na última sincronização. O registro local continua válido; tente sincronizar o item após ${backoffUntil.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}.`
    );
  }

  // Trilha fail-closed antes de qualquer chamada ao Omie: run durável +
  // auditoria de início. Sem trilha, nenhuma consulta sai.
  const { data: run, error: runError } = await admin.from("integration_runs").insert({
    organization_id: organizationId,
    target_system: "omie",
    adapter_version: "omie-product-single-sync-v1",
    mode: "read_only",
    status: "running",
    started_at: syncStartedAt.toISOString(),
    created_by: guard.ctx.userId,
    summary: {
      extraction_type: "product_item_single",
      omie_code: omieCode,
      snapshot_id: snapshotId,
      selected_table_code: selectedTable?.table_code ?? null,
      requested_by: guard.ctx.userId,
    },
  }).select("id").single();
  if (runError || !run?.id) {
    return jsonError(503, "omie_extraction_audit_unavailable", "Não foi possível iniciar a sincronização com trilha de auditoria. Nenhuma consulta foi enviada ao Omie.");
  }
  const runId = String(run.id);
  const finishRun = async (status: "succeeded" | "partial" | "failed", summary: Record<string, unknown>) => {
    await admin.from("integration_runs").update({
      status,
      finished_at: new Date().toISOString(),
      summary: { extraction_type: "product_item_single", omie_code: omieCode, snapshot_id: snapshotId, ...summary },
    }).eq("id", runId).eq("organization_id", organizationId);
  };
  const audit = async (eventType: string, metadata: Record<string, unknown>) => {
    const { error } = await admin.from("audit_events").insert({
      organization_id: organizationId,
      actor_id: guard.ctx.userId,
      event_type: eventType,
      entity_type: "organization_erp_credentials",
      entity_id: `${organizationId}:omie`,
      actor_kind: "user",
      metadata: { ...metadata, actorEmail: guard.ctx.userEmail },
    });
    return !error;
  };
  const startedAudited = await audit("integration.omie_product_item_sync_started", {
    operation: "ConsultarProduto+ListarPosEstoque",
    omieCode,
    snapshotId,
    selectedTableCode: selectedTable?.table_code ?? null,
  });
  if (!startedAudited) {
    await finishRun("failed", { failure_code: "omie_call_audit_unavailable" });
    return jsonError(503, "omie_call_audit_unavailable", "Não foi possível gravar a auditoria da consulta. Nenhuma consulta foi enviada ao Omie.");
  }

  const fail = async (status: number, code: string, detail: string, extra: Record<string, unknown> = {}) => {
    await finishRun("failed", { failure_code: code, omie_calls: omieCallAccountingSnapshot() });
    await audit("integration.omie_sync_failed", {
      mode: "product-item",
      omieCode,
      snapshotId,
      code,
      omieCalls: omieCallAccountingSnapshot(),
    });
    return jsonError(status, code, detail, { omieCode, omieCalls: omieCallAccountingSnapshot(), ...extra });
  };

  try {
    // 1) Produto. Sem casamento de código: aborta sem gravar nada.
    const product = await fetchOmieProductSingle(credentials, omieCode);
    if (!product.ok) {
      const detail = product.reason === "code_mismatch"
        ? `O Omie devolveu o código ${product.returnedCode} para o item ${omieCode}; por segurança nada foi gravado. Método por item a confirmar no QA.`
        : `O Omie não devolveu o código do item ${omieCode} na consulta; nada foi gravado. Método por item a confirmar no QA.`;
      return fail(502, "omie_product_item_not_confirmed", detail, {
        layers: { product: { status: "not_confirmed", reason: product.reason, returnedCode: product.returnedCode } },
        before: itemView(before, beforeTablePrices),
      });
    }

    // 2) Custo e 3) tabelas: camada que falha ou não casa é nomeada e
    // preserva o local; rate limit interrompe as chamadas seguintes.
    let rateLimited = false;
    type LayerNotConfirmed = {
      status: "not_confirmed";
      reason: string;
      code?: string;
      detail?: string;
      returnedCode?: string | null;
    };
    const layerError = (error: unknown): LayerNotConfirmed => {
      const code = error instanceof OmieClientError ? error.code : "unknown";
      if (code === "omie_rate_limited") rateLimited = true;
      return { status: "not_confirmed", reason: "omie_error", code, detail: sanitizeOmieErrorDetail(error) };
    };

    let cost: Awaited<ReturnType<typeof fetchOmieProductCostSingle>> | LayerNotConfirmed;
    try {
      cost = await fetchOmieProductCostSingle(credentials, {
        omieCode,
        positionDate: omieDate(syncStartedAt),
      });
    } catch (error) {
      cost = layerError(error);
    }

    // Tabela selecionada: preço vem de tabelas_preco do ConsultarProduto,
    // sem chamada extra. Sem tabela selecionada, nenhuma tabela é
    // alterada — e isso é nomeado, não silencioso.
    const priceResults: Array<SinglePriceResult | (LayerNotConfirmed & { table_code: string; table_name: string })> = [];
    if (selectedTable) {
      const fromProduct = product.tablePrices.find((entry) => entry.table_code === selectedTable.table_code);
      if (fromProduct) {
        priceResults.push({
          status: "synced",
          table_code: selectedTable.table_code,
          table_name: selectedTable.table_name,
          table_active: selectedTable.table_active,
          omie_code: omieCode,
          price_minor: fromProduct.price_minor,
          original_minor: null,
          manual: false,
        });
      } else if (rateLimited) {
        priceResults.push({
          status: "not_confirmed",
          table_code: selectedTable.table_code,
          table_name: selectedTable.table_name,
          reason: "omie_error",
          detail: "Omie limitou o consumo antes de confirmar a tabela selecionada.",
          returnedCode: null,
        });
      } else {
        // ConsultarProduto sem tabelas_preco (QA 2026-12-30): fallback
        // somente leitura na tabela selecionada, procurando o item.
        try {
          priceResults.push(await fetchOmieProductPriceSingle(credentials, selectedTable, omieCode));
        } catch (error) {
          priceResults.push({
            ...layerError(error),
            table_code: selectedTable.table_code,
            table_name: selectedTable.table_name,
          });
        }
      }
    }

    // Persistência idempotente: linha do item no snapshot mais recente.
    // Campo ausente na resposta preserva o local; custo só entra quando
    // confirmado (com cost_synced_at); preço de tabela só quando casou.
    const after: LocalProduct = {
      ...before,
      description: product.fields.description ?? before.description,
      unit_price_minor: product.fields.unit_price_minor ?? before.unit_price_minor,
      unit: product.fields.unit !== undefined ? product.fields.unit : before.unit,
      ncm: product.fields.ncm !== undefined ? product.fields.ncm : before.ncm,
      ean: product.fields.ean !== undefined ? product.fields.ean : before.ean,
      family_code: product.fields.family_code !== undefined ? product.fields.family_code : before.family_code,
      family_name: product.fields.family_name !== undefined ? product.fields.family_name : before.family_name,
      ...(cost.status === "synced"
        ? {
            cost_cmc_minor: cost.cost_cmc_minor,
            last_purchase_minor: cost.last_purchase_minor,
            stock_balance: cost.stock_balance,
          }
        : {}),
    };
    const updatePayload: Record<string, unknown> = {
      description: after.description,
      unit_price_minor: after.unit_price_minor,
      unit: after.unit,
      ncm: after.ncm,
      ean: after.ean,
      family_code: after.family_code,
      family_name: after.family_name,
    };
    if (cost.status === "synced") {
      updatePayload.cost_cmc_minor = cost.cost_cmc_minor;
      updatePayload.last_purchase_minor = cost.last_purchase_minor;
      updatePayload.stock_balance = cost.stock_balance;
      updatePayload.cost_synced_at = syncStartedAt.toISOString();
    }
    const { data: updatedRows, error: updateError } = await admin
      .from("erp_products")
      .update(updatePayload)
      .eq("organization_id", organizationId)
      .eq("snapshot_id", snapshotId)
      .eq("omie_code", omieCode)
      .select("id");
    if (updateError || !updatedRows?.length) {
      return fail(502, "product_item_persist_failed", "O Omie respondeu, mas não foi possível gravar o item no registro local; o dado local foi preservado.");
    }

    const confirmedPrices = priceResults.filter(
      (result): result is Extract<SinglePriceResult, { status: "synced" }> => result.status === "synced"
    );
    let pricesPersisted = true;
    if (confirmedPrices.length) {
      const { error } = await admin.from("erp_product_prices").upsert(
        confirmedPrices.map((price) => ({
          organization_id: organizationId,
          snapshot_id: snapshotId,
          table_code: price.table_code,
          table_name: price.table_name,
          table_active: price.table_active,
          omie_code: price.omie_code,
          price_minor: price.price_minor,
          original_minor: price.original_minor,
          manual: price.manual,
        })),
        { onConflict: "organization_id,snapshot_id,table_code,omie_code" }
      );
      if (error) pricesPersisted = false;
    }

    const afterTablePrices = beforeTablePrices.map((entry) => {
      const confirmed = confirmedPrices.find((price) => price.table_code === entry.tableCode);
      return confirmed && pricesPersisted ? { ...entry, priceMinor: confirmed.price_minor } : entry;
    });
    for (const price of confirmedPrices) {
      if (pricesPersisted && !afterTablePrices.some((entry) => entry.tableCode === price.table_code)) {
        afterTablePrices.push({ tableCode: price.table_code, tableName: price.table_name, priceMinor: price.price_minor });
      }
    }

    const tablesLayer = priceResults.map((result) => ({
      tableCode: result.table_code,
      tableName: result.table_name,
      status: result.status === "synced" && !pricesPersisted ? "not_confirmed" : result.status,
      ...(result.status === "synced"
        ? { priceMinor: result.price_minor, ...(pricesPersisted ? {} : { reason: "persist_failed" }) }
        : { reason: result.reason, returnedCode: "returnedCode" in result ? result.returnedCode : null, ...("code" in result && result.code ? { code: result.code } : {}), ...("detail" in result && result.detail ? { detail: result.detail } : {}) }),
    }));
    const partial =
      cost.status !== "synced" ||
      tablesLayer.some((table) => table.status !== "synced");
    const status = partial ? "partial" : "synced";
    const layers = {
      product: { status: "synced", returnedCode: product.returnedCode },
      cost: cost.status === "synced"
        ? { status: "synced", costCmcMinor: cost.cost_cmc_minor, lastPurchaseMinor: cost.last_purchase_minor }
        : { status: "not_confirmed", reason: cost.reason, returnedCode: "returnedCode" in cost ? cost.returnedCode : null, ...("code" in cost && cost.code ? { code: cost.code } : {}), ...("detail" in cost && cost.detail ? { detail: cost.detail } : {}) },
      tables: tablesLayer,
    };
    const omieCalls = omieCallAccountingSnapshot();
    const notConfirmedNames = [
      ...(cost.status !== "synced" ? ["custo"] : []),
      ...tablesLayer.filter((table) => table.status !== "synced").map((table) => `tabela ${table.tableName}`),
    ];
    const updatedNames = [
      "produto",
      ...(cost.status === "synced" ? ["custo"] : []),
      ...tablesLayer.filter((table) => table.status === "synced").map((table) => `tabela ${table.tableName}`),
    ];
    const message = rateLimited
      ? `Item atualizado parcialmente (${updatedNames.join(", ")}): a Omie limitou o consumo (${notConfirmedNames.join(", ")} não confirmado).`
      : partial
        ? `Item atualizado (${updatedNames.join(", ")}); não confirmado no Omie: ${notConfirmedNames.join(", ")} (dado local preservado).`
        : `Item sincronizado com o Omie (${updatedNames.join(", ")}), somente leitura.`;

    await finishRun(partial ? "partial" : "succeeded", {
      status,
      layers,
      omie_calls: omieCalls,
      before: { unit_price_minor: before.unit_price_minor, cost_cmc_minor: before.cost_cmc_minor },
      after: { unit_price_minor: after.unit_price_minor, cost_cmc_minor: after.cost_cmc_minor },
    });
    // Desfecho auditado com consumo. Rate limit no meio do caminho grava
    // falha (alimenta o backoff) mesmo com gravação parcial honesta.
    const outcomeAudited = rateLimited
      ? await audit("integration.omie_sync_failed", {
          mode: "product-item",
          omieCode,
          snapshotId,
          code: "omie_rate_limited",
          status,
          layers,
          omieCalls,
        })
      : await audit("integration.omie_product_item_synced", {
          mode: "product-item",
          omieCode,
          snapshotId,
          status,
          layers,
          omieCalls,
          before: { unitPriceMinor: before.unit_price_minor, costCmcMinor: before.cost_cmc_minor },
          after: { unitPriceMinor: after.unit_price_minor, costCmcMinor: after.cost_cmc_minor },
        });

    return NextResponse.json(
      {
        ok: true,
        status,
        omieCode,
        snapshotId,
        message,
        layers,
        before: itemView(before, beforeTablePrices),
        after: itemView(after, afterTablePrices),
        omieCalls,
        auditRecorded: outcomeAudited,
        syncedAt: syncStartedAt.toISOString(),
      },
      { status: rateLimited ? 429 : 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    const code = error instanceof OmieClientError ? error.code : "unknown";
    console.error(JSON.stringify({
      event: "omie_product_item_sync_failed",
      organizationId,
      omieCode,
      code,
      message: error instanceof Error ? error.message.slice(0, 300) : String(error).slice(0, 300),
    }));
    const detail = error instanceof OmieClientError
      ? error.message
      : "Não foi possível sincronizar o item com o Omie agora; o dado local foi preservado.";
    return fail(code === "omie_rate_limited" ? 429 : 502, code === "unknown" ? "omie_product_item_sync_failed" : code, detail, {
      before: itemView(before, beforeTablePrices),
    });
  }
}

/**
 * Fila única por organização no processo, com contabilidade de chamadas
 * do início ao fim — mesmo contrato do sync-titles. Pedido concorrente
 * recebe 409 honesto em vez de dobrar o consumo na API.
 */
const syncInFlight = new Map<string, Promise<Response>>();

export async function POST(request: Request) {
  const peek = await request.clone().json().catch(() => null);
  const organizationId = String(peek?.organizationId ?? "");
  if (organizationId && syncInFlight.has(organizationId)) {
    return jsonError(409, "omie_sync_in_progress", "Já há uma sincronização Omie em andamento neste workspace. Aguarde ela concluir; o registro local segue válido.");
  }
  const run = runWithOmieCallAccounting(() => handleSyncItemPost(request));
  if (organizationId) {
    syncInFlight.set(organizationId, run);
    run.finally(() => {
      if (syncInFlight.get(organizationId) === run) syncInFlight.delete(organizationId);
    }).catch(() => undefined);
  }
  return run;
}
