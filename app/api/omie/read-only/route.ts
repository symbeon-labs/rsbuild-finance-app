/**
 * GET /api/omie/read-only?organizationId=&resource=status|titles&year=2026&month=11
 *
 * Abrir a tela lê o registro local permanente — nunca chama a API Omie
 * para mostrar estado. `status` devolve contagens do registro, último
 * sync com sucesso e última tentativa (com aviso honesto se ela falhou
 * ou foi limitada). `titles` devolve os títulos do mês do banco local.
 * A Omie só entra em POST /api/omie/sync-titles, a pedido do operador,
 * e aí só o incremental (novos/alterados desde o watermark).
 *
 * Exige sessão, membership e capability reconciliation. Não grava nada.
 */
import "server-only";
import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { requireOmieGate } from "@/lib/api/omie-gate";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasActiveStoredOmieCredentials } from "@/lib/erp-credentials-store";
import { OmieClientError, buildOmieMonthPeriod } from "@/lib/omie/read-only-policy";
import { buildTitleReport, type TitleView } from "@/lib/omie/read-only-report";
import { readAllRows } from "@/lib/api/read-all";
import {
  buildLocalRegistryStatus,
  type OmieSyncAttempt,
} from "@/lib/omie/local-registry-status";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function jsonError(status: number, error: string, detail: string) {
  return NextResponse.json(
    { error, detail },
    { status, headers: { "Cache-Control": "no-store" } }
  );
}

const SYNC_EVENT_TYPES = [
  "integration.omie_titles_synced",
  "integration.omie_sync_failed",
] as const;

async function loadLocalStatus(organizationId: string) {
  const admin = createAdminClient();
  const countSide = async (table: "payable_titles" | "receivable_titles") => {
    const { count, error } = await admin
      .from(table)
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("source_system", "omie_api");
    if (error) throw new OmieClientError("Não foi possível ler o registro local de títulos.", "local_registry_unavailable");
    return count ?? 0;
  };

  const [payablesCount, receivablesCount, credentialsConfigured, events] = await Promise.all([
    countSide("payable_titles"),
    countSide("receivable_titles"),
    hasActiveStoredOmieCredentials(organizationId).catch(() => false),
    admin
      .from("audit_events")
      .select("event_type, occurred_at, metadata")
      .eq("organization_id", organizationId)
      .in("event_type", [...SYNC_EVENT_TYPES])
      .order("occurred_at", { ascending: false })
      .limit(10),
  ]);
  if (events.error) {
    throw new OmieClientError("Não foi possível ler o histórico de sincronização local.", "local_registry_unavailable");
  }

  const attempts: OmieSyncAttempt[] = [];
  let lastSync: ReturnType<typeof buildLocalRegistryStatus>["lastSync"] = null;
  for (const event of events.data ?? []) {
    const metadata = (event.metadata && typeof event.metadata === "object"
      ? event.metadata
      : {}) as Record<string, unknown>;
    const at = String(event.occurred_at);
    const omieCalls = (metadata.omieCalls as { calls?: unknown } | null)?.calls;
    const calls = typeof omieCalls === "number" ? omieCalls : null;
    if (event.event_type === "integration.omie_titles_synced") {
      attempts.push({ at, outcome: "success", failureCode: null, mode: typeof metadata.mode === "string" ? metadata.mode : null, omieCalls: calls });
      if (!lastSync) {
        const sideSynced = (side: unknown) => {
          const synced = (side as { synced?: unknown } | null)?.synced;
          return typeof synced === "number" ? synced : null;
        };
        lastSync = {
          at,
          mode: typeof metadata.mode === "string" ? metadata.mode : null,
          payablesSynced: sideSynced(metadata.payables),
          receivablesSynced: sideSynced(metadata.receivables),
        };
      }
    } else {
      attempts.push({
        at,
        outcome: "failed",
        failureCode: typeof metadata.code === "string" ? metadata.code : null,
        mode: typeof metadata.mode === "string" ? metadata.mode : null,
        omieCalls: calls,
      });
    }
  }

  return buildLocalRegistryStatus({
    credentialsConfigured,
    payablesCount,
    receivablesCount,
    lastSync,
    attempts,
  });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const organizationId = url.searchParams.get("organizationId") ?? "";
  const resource = url.searchParams.get("resource") ?? "status";

  const guard = await requireOrgContext(
    request,
    organizationId,
    ["owner", "admin", "operator", "viewer"],
    "reconciliation"
  );
  if (!guard.ok) return guard.response;
  const gate = await requireOmieGate(guard.ctx, organizationId);
  if (gate) return gate;

  if (resource !== "status" && resource !== "titles") {
    return jsonError(400, "omie_resource_invalid", "Recurso inválido. Use status ou titles.");
  }

  try {
    if (resource === "status") {
      const status = await loadLocalStatus(organizationId);
      return NextResponse.json(status, { status: 200, headers: { "Cache-Control": "private, max-age=30, stale-while-revalidate=60" } });
    }

    const year = Number(url.searchParams.get("year") ?? "2026");
    const month = Number(url.searchParams.get("month") ?? "11");
    // Registro permanente local é a base: títulos do mês vêm do banco,
    // sem chamar a API da Omie. A Omie só entra na sincronização.
    const period = buildOmieMonthPeriod(year, month);
    const from = `${year}-${String(month).padStart(2, "0")}-01`;
    const to = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
    const loadSide = async (table: "payable_titles" | "receivable_titles"): Promise<TitleView[]> => {
      // Mês completo pelo helper único: .limit(5000) era cortado em
      // 1.000 pelo PostgREST com truncated:false fixo no relatório.
      let data: any[];
      try {
        data = (await readAllRows((fromRow, toRow) => guard.ctx.supabase
          .from(table)
          .select(table === "payable_titles" ? "id, document_number, due_date, amount_minor, status, category, source_reference, supplier_name" : "id, document_number, due_date, amount_minor, status, category, source_reference, customer_name")
          .eq("organization_id", organizationId)
          .eq("source_system", "omie_api")
          .gte("due_date", from)
          .lte("due_date", to)
          .order("due_date", { ascending: true })
          .order("id", { ascending: true })
          .range(fromRow, toRow))).rows;
      } catch {
        throw new OmieClientError("Não foi possível ler os títulos do registro local.", "local_titles_unavailable");
      }
      return data.map((row) => ({
        id: Number(row.source_reference) || 0,
        documentNumber: String(row.document_number ?? ""),
        counterpartyName: String((row as any).supplier_name ?? (row as any).customer_name ?? ""),
        dueDate: String(row.due_date ?? ""),
        amount: Number(row.amount_minor) / 100,
        status: String(row.status ?? ""),
        accountId: null,
        categoryCode: String(row.category ?? ""),
      }));
    };
    const [payables, receivables] = await Promise.all([loadSide("payable_titles"), loadSide("receivable_titles")]);
    const report = (direction: "pagar" | "receber", records: TitleView[]) =>
      buildTitleReport(direction, { records, reportedTotal: records.length, reportedPages: 1, pagesFetched: 1, truncated: false, stop: null });
    return NextResponse.json({
      period,
      filterNote: "Do registro local permanente, por vencimento. Sincronize as alterações para atualizar.",
      payables: report("pagar", payables),
      receivables: report("receber", receivables),
      readOnly: true,
    }, { status: 200, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const code = error instanceof OmieClientError ? error.code : "unknown";
    const detail = error instanceof OmieClientError
      ? error.message
      : "Não foi possível ler o registro local agora.";
    console.error(JSON.stringify({
      event: "omie_local_read_failed",
      organizationId,
      resource,
      code,
    }));
    const status = code === "omie_period_invalid" || code === "omie_page_invalid" ? 400 : 503;
    return jsonError(status, code === "unknown" ? "local_registry_unavailable" : code, detail);
  }
}
