/**
 * POST /api/omie/sync-titles { organizationId }
 *
 * Omie read-only extraction with a durable integration_runs record.
 * Every normalized title is linked to the run and receives an integration_records
 * evidence row. The endpoint is restricted to QA/sandbox until homologated.
 */
import "server-only";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveStoredOrgOmieCredentials } from "@/lib/erp-credentials-store";
import { recordAuditEvent } from "@/lib/api/audit";
import { isOmieApiSyncEnabledForSlug } from "@/lib/workspace-module-access";
import { OmieClientError } from "@/lib/omie/read-only-policy";
import {
  fetchOmieEnrichment,
  fetchOpenOmieTitles,
  type OmieTitleSide,
  type SyncedTitleRow,
} from "@/lib/omie/title-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const ADAPTER_VERSION = "omie-title-sync-v2";

function jsonError(status: number, error: string, detail: string) {
  return NextResponse.json({ error, detail }, { status, headers: { "Cache-Control": "no-store" } });
}

function sha256(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

async function upsertSide(
  admin: ReturnType<typeof createAdminClient>,
  organizationId: string,
  extractionId: string,
  side: OmieTitleSide,
  rows: SyncedTitleRow[],
  complete: boolean
) {
  const table = side === "payable" ? "payable_titles" : "receivable_titles";
  const payload = rows.map((row) => {
    const { counterparty_code: _code, counterparty_name, counterparty_doc, installment, ...rest } = row;
    const common = { ...rest, source_extraction_id: extractionId };
    return side === "payable"
      ? { ...common, supplier_name: counterparty_name, supplier_document: counterparty_doc, currency: "BRL" }
      : { ...common, customer_name: counterparty_name, customer_doc: counterparty_doc };
  });

  for (let i = 0; i < payload.length; i += 500) {
    const { error } = await admin
      .from(table)
      .upsert(payload.slice(i, i + 500), { onConflict: "organization_id,deduplication_key" });
    if (error) throw new Error(`sync_upsert_failed:${side}:${error.code ?? "unknown"}`);
  }

  const evidence = rows.map((row) => ({
    organization_id: organizationId,
    integration_run_id: extractionId,
    external_record_id: row.source_reference,
    outcome: "accepted",
    payload_hash: sha256(row),
    details: { side, deduplication_key: row.deduplication_key, source_system: row.source_system },
  }));
  for (let i = 0; i < evidence.length; i += 500) {
    const { error } = await admin.from("integration_records").insert(evidence.slice(i, i + 500));
    if (error) throw new Error(`sync_evidence_insert_failed:${side}:${error.code ?? "unknown"}`);
  }

  let closed = 0;
  if (complete) {
    const seen = new Set(rows.map((r) => r.deduplication_key));
    const { data: existing, error } = await admin
      .from(table)
      .select("id, deduplication_key")
      .eq("organization_id", organizationId)
      .eq("source_system", "omie_api")
      .in("status", side === "payable" ? ["open", "partially_paid"] : ["pendente", "parcial"]);
    if (error) throw new Error(`sync_stale_read_failed:${side}`);
    const staleIds = (existing ?? [])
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
  return { synced: rows.length, closed, evidenceRecords: evidence.length };
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return jsonError(403, "origin_forbidden", "Origem não autorizada.");
  }
  const body = await request.json().catch(() => null);
  const organizationId = String(body?.organizationId ?? "");
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin", "operator"], "finance");
  if (!guard.ok) return guard.response;

  const { data: organization, error: organizationError } = await guard.ctx.supabase
    .from("organizations").select("slug").eq("id", organizationId).maybeSingle();
  if (organizationError || !organization) {
    return jsonError(503, "organization_unavailable", "Não foi possível confirmar a organização.");
  }
  if (!isOmieApiSyncEnabledForSlug(organization.slug)) {
    return jsonError(403, "omie_api_sync_in_development", "A sincronização direta via API Omie permanece restrita a workspaces QA e sandbox.");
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

  const admin = createAdminClient();
  const startedAt = new Date().toISOString();
  const { data: run, error: runError } = await admin.from("integration_runs").insert({
    organization_id: organizationId,
    target_system: "omie",
    adapter_version: ADAPTER_VERSION,
    mode: "read_only",
    status: "running",
    started_at: startedAt,
    created_by: guard.ctx.userId,
    summary: { extraction_type: "open_titles", requested_by: guard.ctx.userId, environment_slug: organization.slug },
  }).select("id").single();
  if (runError || !run?.id) {
    return jsonError(503, "omie_extraction_audit_unavailable", "Não foi possível iniciar a extração com trilha de auditoria. Nenhuma consulta foi enviada ao Omie.");
  }
  const extractionId = String(run.id);

  try {
    const enrichment = await fetchOmieEnrichment(credentials);
    const payables = await fetchOpenOmieTitles(credentials, organizationId, "payable", enrichment.counterpartyNames, undefined, enrichment);
    const receivables = await fetchOpenOmieTitles(credentials, organizationId, "receivable", enrichment.counterpartyNames, undefined, enrichment);
    const payableResult = await upsertSide(admin, organizationId, extractionId, "payable", payables.rows, payables.complete);
    const receivableResult = await upsertSide(admin, organizationId, extractionId, "receivable", receivables.rows, receivables.complete);

    const complete = payables.complete && receivables.complete;
    const summary = {
      extraction_type: "open_titles",
      endpoints: ["financas/contapagar.ListarContasPagar", "financas/contareceber.ListarContasReceber"],
      payables: { ...payableResult, reportedTotal: payables.reportedTotal, pagesFetched: payables.pagesFetched, complete: payables.complete },
      receivables: { ...receivableResult, reportedTotal: receivables.reportedTotal, pagesFetched: receivables.pagesFetched, complete: receivables.complete },
      records_received: payables.reportedTotal + receivables.reportedTotal,
      records_normalized: payables.rows.length + receivables.rows.length,
      records_rejected_by_mapper: Math.max(0, payables.reportedTotal - payables.rows.length) + Math.max(0, receivables.reportedTotal - receivables.rows.length),
    };
    const { error: finishError } = await admin.from("integration_runs").update({
      status: complete ? "completed" : "partial",
      finished_at: new Date().toISOString(),
      summary,
    }).eq("id", extractionId).eq("organization_id", organizationId);
    if (finishError) throw new Error("sync_run_finalize_failed");

    await recordAuditEvent({
      organizationId,
      actorId: guard.ctx.userId,
      actorEmail: guard.ctx.userEmail,
      eventType: "integration.omie_titles_synced",
      entityType: "integration_runs",
      entityId: extractionId,
      metadata: summary,
    });

    return NextResponse.json({
      ok: true,
      extractionId,
      extractionStatus: complete ? "completed" : "partial",
      payables: { ...payableResult, reportedTotal: payables.reportedTotal, complete: payables.complete },
      receivables: { ...receivableResult, reportedTotal: receivables.reportedTotal, complete: receivables.complete },
      syncedAt: new Date().toISOString(),
    }, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const code = error instanceof OmieClientError ? error.code : "unknown";
    await admin.from("integration_runs").update({
      status: "failed",
      finished_at: new Date().toISOString(),
      summary: { extraction_type: "open_titles", failure_code: code },
    }).eq("id", extractionId).eq("organization_id", organizationId);
    console.error(JSON.stringify({ event: "omie_title_sync_failed", organizationId, extractionId, code }));
    const detail = error instanceof OmieClientError
      ? error.message
      : error instanceof Error && error.message.startsWith("sync_")
        ? `Falha ao gravar títulos sincronizados (${error.message}).`
        : "Não foi possível sincronizar os títulos do Omie agora.";
    return jsonError(code === "omie_rate_limited" ? 429 : 502, code === "unknown" ? "omie_title_sync_failed" : code, detail);
  }
}
