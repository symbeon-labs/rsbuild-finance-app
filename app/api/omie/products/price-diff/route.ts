/**
 * POST /api/omie/products/price-diff { organizationId, phase, ... }
 *
 * Lote A da automação de preço desatualizado (JX, 2026-12-30):
 * probe + diff seco produtos/custo Omie × registro local, em fases
 * página a página (loop completo numa rota estoura o teto, como no
 * sync de produtos). Somente leitura: não alerta, não muda preço, não
 * grava produto/custo, não escreve no Omie. Persistência = run +
 * auditoria existentes; nenhuma migration.
 *
 * Fases: probe (cria run, testa filtro candidato e forma da resposta)
 * → products/costs por página (diff da página) → finish (fecha run e
 * auditoria com o relatório agregado; removidos calculados no servidor).
 */
import "server-only";
import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { requireOmieGate } from "@/lib/api/omie-gate";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveStoredOrgOmieCredentials } from "@/lib/erp-credentials-store";
import { OmieClientError, OMIE_READ_ENDPOINTS } from "@/lib/omie/read-only-policy";
import {
  executeOmieCall,
  omieCallAccountingSnapshot,
  runWithOmieCallAccounting,
} from "@/lib/omie/read-only-client";
import { fetchOmieProductCostsPage, fetchOmieProductsPage } from "@/lib/omie/title-sync";
import { sanitizeOmieErrorDetail } from "@/lib/omie/product-single-sync";
import {
  diffPricePage,
  filterVerdict,
  probeShape,
  removedCodes,
  type PriceFingerprint,
} from "@/lib/omie/price-dry-diff";
import { PRODUCTS_SNAPSHOT_LABEL } from "@/lib/omie-products-registry";
import { omieSyncBackoffUntil, type OmieSyncAttempt } from "@/lib/omie/local-registry-status";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Admin = ReturnType<typeof createAdminClient>;

function jsonError(status: number, error: string, detail: string) {
  return NextResponse.json({ error, detail }, { status, headers: { "Cache-Control": "no-store" } });
}
function jsonOk(body: Record<string, unknown>) {
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}
function omieDate(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric",
  }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${value("day")}/${value("month")}/${value("year")}`;
}

async function latestSnapshotId(admin: Admin, organizationId: string): Promise<string | null> {
  const { data } = await admin
    .from("erp_snapshots").select("id")
    .eq("organization_id", organizationId)
    .eq("source_label", PRODUCTS_SNAPSHOT_LABEL)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (data?.id) return String(data.id);
  const { data: latest } = await admin
    .from("erp_products").select("snapshot_id")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  return latest?.snapshot_id ? String(latest.snapshot_id) : null;
}

async function localByCodes(
  admin: Admin, organizationId: string, snapshotId: string, codes: string[]
): Promise<Map<string, PriceFingerprint>> {
  const map = new Map<string, PriceFingerprint>();
  if (!codes.length) return map;
  const { data, error } = await admin
    .from("erp_products")
    .select("omie_code, unit_price_minor, cost_cmc_minor, last_purchase_minor")
    .eq("organization_id", organizationId)
    .eq("snapshot_id", snapshotId)
    .in("omie_code", codes);
  if (error) throw new Error("products_registry_read_failed");
  for (const row of data ?? []) {
    map.set(String(row.omie_code), {
      omie_code: String(row.omie_code),
      unit_price_minor: row.unit_price_minor == null ? null : Number(row.unit_price_minor),
      cost_cmc_minor: row.cost_cmc_minor == null ? null : Number(row.cost_cmc_minor),
      last_purchase_minor: row.last_purchase_minor == null ? null : Number(row.last_purchase_minor),
    });
  }
  return map;
}

async function recentAttempts(admin: Admin, organizationId: string): Promise<OmieSyncAttempt[]> {
  const { data } = await admin
    .from("audit_events").select("event_type, occurred_at, metadata")
    .eq("organization_id", organizationId)
    .in("event_type", ["integration.omie_titles_synced", "integration.omie_product_item_synced", "integration.omie_sync_failed"])
    .order("occurred_at", { ascending: false }).limit(10);
  return (data ?? []).map((event) => {
    const metadata = (event.metadata && typeof event.metadata === "object" ? event.metadata : {}) as Record<string, unknown>;
    return {
      at: String(event.occurred_at),
      outcome: event.event_type === "integration.omie_sync_failed" ? "failed" as const : "success" as const,
      failureCode: typeof metadata.code === "string" ? metadata.code : null,
      mode: typeof metadata.mode === "string" ? metadata.mode : null,
    };
  });
}

async function handlePost(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return jsonError(403, "origin_forbidden", "Origem não autorizada.");
  }
  const body = await request.json().catch(() => null);
  const organizationId = String(body?.organizationId ?? "");
  const phase = String(body?.phase ?? "");
  if (!["probe", "products", "costs", "finish"].includes(phase)) {
    return jsonError(400, "phase_required", "Informe a fase do diff seco: probe, products, costs ou finish.");
  }
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin", "operator"], "finance");
  if (!guard.ok) return guard.response;
  const gate = await requireOmieGate(guard.ctx, organizationId);
  if (gate) return gate;

  const admin = createAdminClient();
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

  if (phase === "finish") {
    const runId = String(body?.runId ?? "");
    const seen = Array.isArray(body?.seenProductCodes)
      ? body.seenProductCodes.map(String).slice(0, 10000)
      : [];
    const summary = (body?.summary && typeof body.summary === "object" ? body.summary : {}) as Record<string, unknown>;
    const { data: run } = await admin
      .from("integration_runs").select("id, summary")
      .eq("id", runId).eq("organization_id", organizationId).eq("status", "running").maybeSingle();
    if (!run?.id) return jsonError(404, "price_diff_run_absent", "Execução do diff seco não encontrada ou já fechada.");
    const snapshotId = String((run.summary as Record<string, unknown>)?.snapshot_id ?? "");
    const localCodes: string[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await admin
        .from("erp_products").select("omie_code")
        .eq("organization_id", organizationId).eq("snapshot_id", snapshotId)
        .range(from, from + 999);
      if (error) return jsonError(502, "products_registry_read_failed", "Não foi possível ler o registro local para fechar o diff.");
      for (const row of data ?? []) localCodes.push(String(row.omie_code));
      if (!data || data.length < 1000) break;
    }
    const removed = removedCodes(localCodes, seen);
    const finalSummary = {
      extraction_type: "price_dry_diff",
      snapshot_id: snapshotId,
      dry_run: true,
      local_total: localCodes.length,
      seen_total: new Set(seen).size,
      removed_count: removed.length,
      removed_examples: removed.slice(0, 20),
      ...summary,
    };
    await admin.from("integration_runs").update({
      status: summary.complete === true ? "succeeded" : "partial",
      finished_at: new Date().toISOString(),
      summary: finalSummary,
    }).eq("id", runId).eq("organization_id", organizationId);
    await audit("integration.omie_price_dry_diff_finished", { mode: "price-dry-diff", runId, ...finalSummary });
    return jsonOk({ runId, removedCount: removed.length, removedExamples: removed.slice(0, 20), localTotal: localCodes.length });
  }

  let credentials: Awaited<ReturnType<typeof resolveStoredOrgOmieCredentials>>;
  try {
    credentials = await resolveStoredOrgOmieCredentials(organizationId);
  } catch {
    return jsonError(503, "omie_credentials_unavailable", "Não foi possível acessar as credenciais Omie deste workspace.");
  }
  if (!credentials) {
    return jsonError(503, "omie_credentials_not_configured", "Configure e valide as credenciais Omie em Governança & Identidade → Integrações ERP.");
  }
  const snapshotId = await latestSnapshotId(admin, organizationId);
  if (!snapshotId) {
    return jsonError(404, "products_snapshot_absent", "Nenhum produto no registro local. Sincronize os produtos do Omie antes do diff seco.");
  }
  const startedAt = new Date();

  try {
    return await runWithOmieCallAccounting(async () => {
      if (phase === "probe") {
        const { data: runningRun } = await admin
          .from("integration_runs").select("id")
          .eq("organization_id", organizationId).eq("target_system", "omie").eq("status", "running")
          .gte("started_at", new Date(startedAt.getTime() - 10 * 60_000).toISOString())
          .limit(1).maybeSingle();
        if (runningRun) {
          return jsonError(409, "omie_sync_in_progress", "Já há uma sincronização Omie em andamento neste workspace. Aguarde ela concluir.");
        }
        const backoffUntil = omieSyncBackoffUntil(await recentAttempts(admin, organizationId), startedAt);
        if (backoffUntil) {
          return jsonError(429, "omie_rate_limited", `A Omie limitou o consumo na última sincronização. Tente o diff seco após ${backoffUntil.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" })}.`);
        }
        const { data: run, error: runError } = await admin.from("integration_runs").insert({
          organization_id: organizationId,
          target_system: "omie",
          adapter_version: "omie-price-dry-diff-v1",
          mode: "read_only",
          status: "running",
          started_at: startedAt.toISOString(),
          created_by: guard.ctx.userId,
          summary: { extraction_type: "price_dry_diff", dry_run: true, snapshot_id: snapshotId, requested_by: guard.ctx.userId },
        }).select("id").single();
        if (runError || !run?.id) {
          return jsonError(503, "omie_extraction_audit_unavailable", "Não foi possível iniciar o diff seco com trilha de auditoria. Nenhuma consulta foi enviada ao Omie.");
        }
        const runId = String(run.id);
        const audited = await audit("integration.omie_price_dry_diff_started", {
          operation: "ListarProdutos+ListarPosEstoque", runId, snapshotId, dryRun: true,
        });
        if (!audited) {
          await admin.from("integration_runs").update({ status: "failed", finished_at: new Date().toISOString() }).eq("id", runId);
          return jsonError(503, "omie_call_audit_unavailable", "Não foi possível gravar a auditoria. Nenhuma consulta foi enviada ao Omie.");
        }
        const since = new Date(startedAt.getTime() - 7 * 24 * 60 * 60_000);
        const productsPayload = await executeOmieCall<Record<string, unknown>>({
          credentials, path: OMIE_READ_ENDPOINTS.products.path, call: OMIE_READ_ENDPOINTS.products.call,
          param: [{ pagina: 1, registros_por_pagina: 100, apenas_importado_api: "N", filtrar_apenas_omiepdv: "N" }],
        });
        const productsShape = probeShape(productsPayload, "produto_servico_cadastro");
        let filteredShape = null;
        let filteredError: string | null = null;
        try {
          const filteredPayload = await executeOmieCall<Record<string, unknown>>({
            credentials, path: OMIE_READ_ENDPOINTS.products.path, call: OMIE_READ_ENDPOINTS.products.call,
            param: [{
              pagina: 1, registros_por_pagina: 100, apenas_importado_api: "N", filtrar_apenas_omiepdv: "N",
              filtrar_por_data_de: omieDate(since), filtrar_por_data_ate: omieDate(startedAt),
            }],
          });
          filteredShape = probeShape(filteredPayload, "produto_servico_cadastro");
        } catch (error) {
          filteredError = sanitizeOmieErrorDetail(error);
        }
        const costsPayload = await executeOmieCall<Record<string, unknown>>({
          credentials, path: OMIE_READ_ENDPOINTS.stockPosition.path, call: OMIE_READ_ENDPOINTS.stockPosition.call,
          param: [{ nPagina: 1, nRegPorPagina: 100, dDataPosicao: omieDate(startedAt), cExibeTodos: "S", codigo_local_estoque: 0 }],
        });
        const costsShape = probeShape(costsPayload, "produtos");
        return jsonOk({
          runId, snapshotId,
          probe: {
            products: productsShape,
            productsFiltered7d: filteredShape,
            filteredError,
            filterVerdict: filterVerdict({
              unfilteredTotal: productsShape.totalRecords,
              filteredTotal: filteredShape?.totalRecords ?? null,
              filteredError: Boolean(filteredError),
            }),
            costs: costsShape,
          },
          omieCalls: omieCallAccountingSnapshot(),
        });
      }

      // Fases de página: o run do probe precisa estar aberto neste workspace.
      const runId = String(body?.runId ?? "");
      const page = Math.max(1, Math.min(100, Number(body?.page ?? 1) || 1));
      const { data: run } = await admin
        .from("integration_runs").select("id, summary")
        .eq("id", runId).eq("organization_id", organizationId).eq("status", "running").maybeSingle();
      if (!run?.id || (run.summary as Record<string, unknown>)?.extraction_type !== "price_dry_diff") {
        return jsonError(404, "price_diff_run_absent", "Execução do diff seco não encontrada ou já fechada.");
      }
      if (phase === "products") {
        const result = await fetchOmieProductsPage(credentials, page);
        const remote: PriceFingerprint[] = result.rows.map((row) => ({
          omie_code: row.omie_code, unit_price_minor: row.unit_price_minor,
          cost_cmc_minor: null, last_purchase_minor: null,
        }));
        const local = await localByCodes(admin, organizationId, snapshotId, remote.map((row) => row.omie_code));
        const diff = diffPricePage(local, remote, ["unit_price_minor"]);
        return jsonOk({
          runId, phase, page: result.page, totalPages: result.totalPages, totalRecords: result.totalRecords,
          changed: diff.changed, newCodes: diff.newCodes, unchanged: diff.unchanged, seenCodes: diff.seenCodes,
          omieCalls: omieCallAccountingSnapshot(),
        });
      }
      const result = await fetchOmieProductCostsPage(credentials, page, omieDate(startedAt));
      const remote: PriceFingerprint[] = result.rows.map((row) => ({
        omie_code: row.omie_code, unit_price_minor: null,
        cost_cmc_minor: row.cost_cmc_minor, last_purchase_minor: row.last_purchase_minor,
      }));
      const local = await localByCodes(admin, organizationId, snapshotId, remote.map((row) => row.omie_code));
      // Custo só compara onde o local tem o item; código só no estoque
      // não é produto novo da Precificação.
      const knownRemote = remote.filter((row) => local.has(row.omie_code));
      const diff = diffPricePage(local, knownRemote, ["cost_cmc_minor", "last_purchase_minor"]);
      return jsonOk({
        runId, phase, page: result.page, totalPages: result.totalPages, totalRecords: result.totalRecords,
        changed: diff.changed, newCodes: [], unchanged: diff.unchanged, seenCodes: diff.seenCodes,
        unknownCostCodes: remote.length - knownRemote.length,
        omieCalls: omieCallAccountingSnapshot(),
      });
    });
  } catch (error) {
    const code = error instanceof OmieClientError ? error.code : "unknown";
    return jsonError(
      code === "omie_rate_limited" ? 429 : 502,
      code === "omie_rate_limited" ? "omie_rate_limited" : "omie_price_diff_failed",
      code === "omie_rate_limited"
        ? "A Omie limitou o consumo durante o diff seco. O registro local não foi alterado; tente de novo em instantes."
        : `Diff seco interrompido: ${sanitizeOmieErrorDetail(error)}`
    );
  }
}

export async function POST(request: Request) {
  return handlePost(request);
}
