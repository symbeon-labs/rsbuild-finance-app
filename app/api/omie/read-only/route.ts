/**
 * GET /api/omie/read-only?organizationId=&resource=status|titles&year=2026&month=11
 *
 * Consulta somente leitura do Omie com credencial isolada por organização.
 * O cofre é a única fonte, inclusive no Mundo do Sabor. Não há chave global.
 * Exige sessão, membership e capability reconciliation. Não grava no Omie nem no banco.
 */
import "server-only";
import { NextResponse } from "next/server";
import { requireOrgContext, type OrgContext } from "@/lib/api/org-guard";
import { requireOmieGate } from "@/lib/api/omie-gate";
import { resolveStoredOrgOmieCredentials } from "@/lib/erp-credentials-store";
import { OmieClientError } from "@/lib/omie/read-only-policy";
import { fetchOmieConnection, omieRouteBudget } from "@/lib/omie/read-only-service";
import { buildOmieMonthPeriod } from "@/lib/omie/read-only-policy";
import { buildTitleReport, type TitleView } from "@/lib/omie/read-only-report";
import type { RsbuildBankAccountView } from "@/lib/omie/read-only-report";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type AccountRow = {
  id: string;
  name: string;
  institution: string | null;
  bank_code: string | null;
  branch_id: string | null;
  external_reference: string | null;
  is_active: boolean;
};

function jsonError(status: number, error: string, detail: string) {
  return NextResponse.json(
    { error, detail },
    { status, headers: { "Cache-Control": "no-store" } }
  );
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

  const { data: organization, error: organizationError } = await guard.ctx.supabase
    .from("organizations")
    .select("slug")
    .eq("id", organizationId)
    .maybeSingle();

  if (organizationError || !organization) {
    return jsonError(503, "organization_unavailable", "Não foi possível confirmar a organização.");
  }
  if (resource !== "status" && resource !== "titles") {
    return jsonError(400, "omie_resource_invalid", "Recurso inválido. Use status ou titles.");
  }

  let credentials: Awaited<ReturnType<typeof resolveStoredOrgOmieCredentials>>;
  try {
    credentials = await resolveStoredOrgOmieCredentials(organizationId);
  } catch {
    return jsonError(
      503,
      "omie_credentials_unavailable",
      "Não foi possível acessar as credenciais Omie deste workspace. Nenhuma consulta foi enviada ao Omie."
    );
  }
  if (!credentials) {
    return jsonError(
      503,
      "omie_credentials_not_configured",
      "Configure e valide as credenciais Omie deste workspace em Governança & Identidade → Integrações ERP. Nenhuma consulta foi enviada ao Omie."
    );
  }

  try {
    const budget = omieRouteBudget();
    if (resource === "status") {
      const accounts = await loadRsbuildAccounts(guard.ctx.supabase, organizationId);
      const connection = await fetchOmieConnection(credentials, accounts, budget);
      return NextResponse.json(connection, { status: 200, headers: { "Cache-Control": "no-store" } });
    }

    const year = Number(url.searchParams.get("year") ?? "2026");
    const month = Number(url.searchParams.get("month") ?? "11");
    // Registro permanente local é a base: títulos do mês vêm do banco,
    // sem chamar a API da Omie. A Omie só entra na sincronização.
    const period = buildOmieMonthPeriod(year, month);
    const from = `${year}-${String(month).padStart(2, "0")}-01`;
    const to = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
    const loadSide = async (table: "payable_titles" | "receivable_titles"): Promise<TitleView[]> => {
      const { data, error } = await guard.ctx.supabase
        .from(table)
        .select(table === "payable_titles" ? "document_number, due_date, amount_minor, status, category, source_reference, supplier_name" : "document_number, due_date, amount_minor, status, category, source_reference, customer_name")
        .eq("organization_id", organizationId)
        .eq("source_system", "omie_api")
        .gte("due_date", from)
        .lte("due_date", to)
        .order("due_date", { ascending: true })
        .limit(5000);
      if (error) throw new OmieClientError("Não foi possível ler os títulos do registro local.", "local_titles_unavailable");
      return (data ?? []).map((row) => ({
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
      : "Não foi possível consultar o Omie agora.";
    console.error(JSON.stringify({
      event: "omie_read_only_failed",
      organizationId,
      resource,
      code,
    }));
    const status = code === "omie_period_invalid" || code === "omie_page_invalid"
      ? 400
      : code === "omie_rate_limited"
        ? 429
        : code === "TIMEOUT"
          ? 504
          : code === "rsbuild_accounts_unavailable"
            ? 503
            : 502;
    return jsonError(status, code === "unknown" ? "omie_read_only_failed" : code, detail);
  }
}

async function loadRsbuildAccounts(
  supabase: OrgContext["supabase"],
  organizationId: string
): Promise<RsbuildBankAccountView[]> {
  const { data, error } = await supabase
    .from("financial_accounts")
    .select("id, name, institution, bank_code, branch_id, external_reference, is_active")
    .eq("organization_id", organizationId)
    .order("name", { ascending: true });

  if (error) {
    throw new OmieClientError("Não foi possível ler as contas bancárias do RSBUILD.", "rsbuild_accounts_unavailable");
  }

  return ((data ?? []) as AccountRow[]).map((row) => ({
    id: row.id,
    name: row.name,
    institution: row.institution,
    bankCode: row.bank_code,
    branchId: row.branch_id,
    accountNumber: row.external_reference,
    isActive: row.is_active,
  }));
}
