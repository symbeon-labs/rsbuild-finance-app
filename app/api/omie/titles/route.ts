/**
 * GET /api/omie/titles?organizationId=&status=ABERTO&dDtVencIni=DD/MM/AAAA&dDtVencFim=DD/MM/AAAA
 *
 * Registro local permanente, zero chamada ao Omie. A versão anterior
 * chamava ListarContasReceber direto, fora da fila/cooldown/auditoria da
 * sincronização (porta lateral, lote 2 auditoria 2026-12-28). Título
 * novo/alterado entra só pela sincronização auditada
 * (POST /api/omie/sync-titles); esta rota só lê o que já foi sincronizado.
 *
 * Requer: role operator|admin|owner + módulo reconciliation ativo.
 */
import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { readAllRows } from "@/lib/api/read-all";

export const dynamic = "force-dynamic";


/** Status Omie pedido → status local do registro. Desconhecido recusa, sem filtro inventado. */
const LOCAL_STATUS: Record<string, string[]> = {
  ABERTO: ["pendente", "parcial"],
  RECEBIDO: ["baixado"],
  CANCELADO: ["cancelado"],
};

function omieDateToIso(value: string | null): string | null | "invalid" {
  if (!value) return null;
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (!match) return "invalid";
  return `${match[3]}-${match[2]}-${match[1]}`;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const organizationId = url.searchParams.get("organizationId") ?? "";

  const guard = await requireOrgContext(request, organizationId, ["owner", "admin", "operator"], "reconciliation");
  if (!guard.ok) return guard.response;
  const { supabase } = guard.ctx;

  const statusParam = (url.searchParams.get("status") ?? "ABERTO").toUpperCase();
  const localStatuses = LOCAL_STATUS[statusParam];
  if (!localStatuses) {
    return NextResponse.json(
      { error: "invalid_status", detail: "Status deve ser ABERTO, RECEBIDO ou CANCELADO." },
      { status: 400, headers: { "Cache-Control": "private, no-store" } }
    );
  }
  const dueFrom = omieDateToIso(url.searchParams.get("dDtVencIni"));
  const dueTo = omieDateToIso(url.searchParams.get("dDtVencFim"));
  if (dueFrom === "invalid" || dueTo === "invalid") {
    return NextResponse.json(
      { error: "invalid_period", detail: "Período de vencimento deve ser dd/mm/aaaa." },
      { status: 400, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  // Leitura completa pelo helper único, sem teto silencioso.
  let rows: any[];
  try {
    rows = (await readAllRows((from, to) => {
      let query = supabase
        .from("receivable_titles")
        .select("id, document_number, customer_name, customer_doc, amount_minor, balance_minor, due_date, issue_date, status, source_reference")
        .eq("organization_id", organizationId)
        .eq("source_system", "omie_api")
        .in("status", localStatuses)
        .order("due_date", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to);
      if (dueFrom) query = query.gte("due_date", dueFrom);
      if (dueTo) query = query.lte("due_date", dueTo);
      return query;
    })).rows;
  } catch (error: any) {
    console.error(JSON.stringify({ event: "rsbuild_omie_local_titles_failed", organizationId, code: error?.code }));
    return NextResponse.json(
      { error: "omie_local_titles_unavailable", detail: "Registro local de títulos indisponível agora." },
      { status: 502, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  const titles = rows.map((row: any) => ({
    id: row.id,
    documentNumber: row.document_number,
    customerName: row.customer_name,
    customerDoc: row.customer_doc ?? undefined,
    amount: Number(row.amount_minor) / 100,
    balance: row.balance_minor == null ? undefined : Number(row.balance_minor) / 100,
    dueDate: row.due_date,
    issueDate: row.issue_date ?? undefined,
    status: statusParam,
    localStatus: row.status,
    sourceReference: row.source_reference ?? undefined,
  }));

  return NextResponse.json(
    { titles, count: titles.length, truncated: false, source: "local_registry", omieCalls: 0 },
    { status: 200, headers: { "Cache-Control": "private, no-store" } }
  );
}
