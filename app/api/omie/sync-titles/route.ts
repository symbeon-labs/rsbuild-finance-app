/**
 * POST /api/omie/sync-titles { organizationId }
 *
 * Sincroniza os títulos abertos do Omie (somente leitura) para
 * payable_titles/receivable_titles da organização, que é o que o motor
 * de conciliação consome. Assim, só o extrato bancário precisa ser
 * importado. Upsert idempotente por deduplication_key omie:<lado>:<id>.
 * Títulos omie_api que saíram da lista de abertos são fechados localmente
 * apenas quando a leitura veio completa.
 */
import "server-only";
import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveStoredOrgOmieCredentials } from "@/lib/erp-credentials-store";
import { recordAuditEvent } from "@/lib/api/audit";
import { OmieClientError } from "@/lib/omie/read-only-policy";
import {
  fetchOmieEnrichment,
  fetchOpenOmieTitles,
  preserveLocalTitleState,
  type OmieTitleSide,
  type SyncedTitleRow,
} from "@/lib/omie/title-sync";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function jsonError(status: number, error: string, detail: string) {
  return NextResponse.json({ error, detail }, { status, headers: { "Cache-Control": "no-store" } });
}

async function upsertSide(
  admin: ReturnType<typeof createAdminClient>,
  organizationId: string,
  side: OmieTitleSide,
  rows: SyncedTitleRow[],
  complete: boolean
) {
  const table = side === "payable" ? "payable_titles" : "receivable_titles";
  const nameColumn = side === "payable" ? "supplier_name" : "customer_name";
  const docColumn = side === "payable" ? "supplier_document" : "customer_doc";
  const existingRows: Array<Record<string, unknown>> = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin
      .from(table)
      .select(`deduplication_key, paid_amount_minor, balance_minor, ${nameColumn}, ${docColumn}`)
      .eq("organization_id", organizationId)
      .eq("source_system", "omie_api")
      .range(from, from + 999);
    if (error) throw new Error(`sync_existing_read_failed:${side}`);
    existingRows.push(...((data ?? []) as unknown as Array<Record<string, unknown>>));
    if (!data || data.length < 1000) break;
  }
  const preservedRows = preserveLocalTitleState(
    side,
    rows,
    existingRows.map((row) => {
      const record = row as unknown as Record<string, unknown>;
      return {
        deduplication_key: String(record.deduplication_key),
        paid_amount_minor: typeof record.paid_amount_minor === "number" ? record.paid_amount_minor : null,
        balance_minor: typeof record.balance_minor === "number" ? record.balance_minor : null,
        counterparty_name: typeof record[nameColumn] === "string" ? record[nameColumn] : null,
        counterparty_doc: typeof record[docColumn] === "string" ? record[docColumn] : null,
      };
    })
  );
  const payload = preservedRows.map((row) => {
    const { counterparty_code: _code, counterparty_name, counterparty_doc, installment, ...rest } = row;
    return side === "payable"
      ? { ...rest, supplier_name: counterparty_name, supplier_document: counterparty_doc, currency: "BRL" }
      : { ...rest, customer_name: counterparty_name, customer_doc: counterparty_doc };
  });

  for (let i = 0; i < payload.length; i += 500) {
    const { error } = await admin
      .from(table)
      .upsert(payload.slice(i, i + 500), { onConflict: "organization_id,deduplication_key" });
    if (error) throw new Error(`sync_upsert_failed:${side}:${error.code ?? "unknown"}`);
  }

  let closed = 0;
  if (complete) {
    const seen = new Set(rows.map((r) => r.deduplication_key));
    const existing: Array<{ id: string; deduplication_key: string }> = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await admin
        .from(table)
        .select("id, deduplication_key")
        .eq("organization_id", organizationId)
        .eq("source_system", "omie_api")
        .in("status", side === "payable" ? ["open", "partially_paid"] : ["pendente", "parcial"])
        .range(from, from + 999);
      if (error) throw new Error(`sync_stale_read_failed:${side}`);
      existing.push(...((data ?? []) as Array<{ id: string; deduplication_key: string }>));
      if (!data || data.length < 1000) break;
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
  return { synced: rows.length, closed };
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

  let credentials: Awaited<ReturnType<typeof resolveStoredOrgOmieCredentials>>;
  try {
    credentials = await resolveStoredOrgOmieCredentials(organizationId);
  } catch {
    return jsonError(503, "omie_credentials_unavailable", "Não foi possível acessar as credenciais Omie deste workspace.");
  }
  if (!credentials) {
    return jsonError(503, "omie_credentials_not_configured", "Configure e valide as credenciais Omie em Governança & Identidade → Integrações ERP.");
  }

  try {
    const enrichment = await fetchOmieEnrichment(credentials);
    const payables = await fetchOpenOmieTitles(credentials, organizationId, "payable", enrichment.counterpartyNames, undefined, enrichment);
    const receivables = await fetchOpenOmieTitles(credentials, organizationId, "receivable", enrichment.counterpartyNames, undefined, enrichment);
    const admin = createAdminClient();
    const payableResult = await upsertSide(admin, organizationId, "payable", payables.rows, payables.complete);
    const receivableResult = await upsertSide(admin, organizationId, "receivable", receivables.rows, receivables.complete);

    await recordAuditEvent({
      organizationId,
      actorId: guard.ctx.userId,
      actorEmail: guard.ctx.userEmail,
      eventType: "integration.omie_titles_synced",
      entityType: "organization_erp_credentials",
      entityId: `${organizationId}:omie`,
      metadata: {
        payables: { ...payableResult, coverage: payables.coverage },
        receivables: { ...receivableResult, coverage: receivables.coverage },
        complete: payables.complete && receivables.complete,
      },
    });

    return NextResponse.json(
      {
        ok: true,
        payables: { ...payableResult, reportedTotal: payables.reportedTotal, complete: payables.complete, coverage: payables.coverage },
        receivables: { ...receivableResult, reportedTotal: receivables.reportedTotal, complete: receivables.complete, coverage: receivables.coverage },
        syncedAt: new Date().toISOString(),
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    const code = error instanceof OmieClientError ? error.code : "unknown";
    console.error(JSON.stringify({ event: "omie_title_sync_failed", organizationId, code }));
    const detail = error instanceof OmieClientError
      ? error.message
      : error instanceof Error && error.message.startsWith("sync_")
        ? `Falha ao gravar títulos sincronizados (${error.message}).`
        : "Não foi possível sincronizar os títulos do Omie agora.";
    return jsonError(code === "omie_rate_limited" ? 429 : 502, code === "unknown" ? "omie_title_sync_failed" : code, detail);
  }
}
