import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { readAllRows } from "@/lib/api/read-all";

export const dynamic = "force-dynamic";

type EvidenceType = "movement" | "payable_title" | "receivable_title";

export async function GET(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(
    request,
    organizationId,
    ["owner", "admin", "operator", "viewer"],
    "reconciliation"
  );
  if (!guard.ok) return guard.response;

  // Leitura completa pelo helper único: .limit(10000) era cortado em
  // 1.000 pelo PostgREST e a evidência sumia sem flag.
  const readEvidence = async (build: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: any }>) => {
    try {
      const result = await readAllRows(build);
      return { data: result.rows, error: null };
    } catch (error) {
      return { data: null, error: error as any };
    }
  };
  const [movementsResult, payablesResult, receivablesResult] = await Promise.all([
    readEvidence((from, to) => guard.ctx.supabase
      .from("erp_movements")
      .select("id, movement_date, description, amount_minor, direction, document_number, category")
      .eq("organization_id", organizationId)
      .order("movement_date", { ascending: false })
      .order("id", { ascending: true })
      .range(from, to)),
    readEvidence((from, to) => guard.ctx.supabase
      .from("payable_titles")
      .select("id, supplier_name, document_number, due_date, settlement_date, amount_minor, paid_amount_minor, balance_minor, status, category, source_system, source_reference")
      .eq("organization_id", organizationId)
      .order("due_date", { ascending: false })
      .order("id", { ascending: true })
      .range(from, to)),
    readEvidence((from, to) => guard.ctx.supabase
      .from("receivable_titles")
      .select("id, customer_name, document_number, due_date, settlement_date, amount_minor, paid_amount_minor, balance_minor, status, category, source_system, source_reference")
      .eq("organization_id", organizationId)
      .order("due_date", { ascending: false })
      .order("id", { ascending: true })
      .range(from, to))
  ]);

  const failed = [movementsResult, payablesResult, receivablesResult].find((result) => result.error);
  if (failed?.error) {
    console.error(JSON.stringify({
      event: "rsbuild_reconciliation_evidence_read_failed",
      organizationId,
      code: failed.error.code
    }));
    return NextResponse.json({ error: "reconciliation_evidence_unavailable" }, { status: 502 });
  }

  const movements = (movementsResult.data ?? []).map((row) => ({
    id: row.id,
    evidenceId: row.id,
    evidenceType: "movement" as EvidenceType,
    date: row.movement_date,
    description: row.description,
    amount: Number(row.amount_minor) / 100,
    direction: row.direction,
    documentNumber: row.document_number ?? undefined,
    category: row.category ?? undefined,
    status: "movement",
    sourceSystem: "omie"
  }));

  const payables = (payablesResult.data ?? []).map((row) => ({
    id: `payable_title:${row.id}`,
    evidenceId: row.id,
    evidenceType: "payable_title" as EvidenceType,
    date: row.settlement_date ?? row.due_date,
    description: row.supplier_name || row.document_number || "Título a pagar",
    amount: Number(row.paid_amount_minor && row.paid_amount_minor > 0 ? row.paid_amount_minor : row.amount_minor) / 100,
    direction: "saída" as const,
    documentNumber: row.document_number ?? row.source_reference ?? undefined,
    category: row.category ?? undefined,
    status: row.status,
    balance: row.balance_minor == null ? undefined : Number(row.balance_minor) / 100,
    sourceSystem: row.source_system ?? "omie"
  }));

  const receivables = (receivablesResult.data ?? []).map((row) => ({
    id: `receivable_title:${row.id}`,
    evidenceId: row.id,
    evidenceType: "receivable_title" as EvidenceType,
    date: row.settlement_date ?? row.due_date,
    description: row.customer_name || row.document_number || "Título a receber",
    amount: Number(row.paid_amount_minor && row.paid_amount_minor > 0 ? row.paid_amount_minor : row.amount_minor) / 100,
    direction: "entrada" as const,
    documentNumber: row.document_number ?? row.source_reference ?? undefined,
    category: row.category ?? undefined,
    status: row.status,
    balance: row.balance_minor == null ? undefined : Number(row.balance_minor) / 100,
    sourceSystem: row.source_system ?? "omie"
  }));

  const evidence = [...movements, ...payables, ...receivables]
    .sort((a, b) => b.date.localeCompare(a.date));

  return NextResponse.json({
    evidence,
    count: evidence.length,
    counts: {
      movements: movements.length,
      payableTitles: payables.length,
      receivableTitles: receivables.length
    },
    truncated: false
  }, {
    status: 200,
    headers: { "Cache-Control": "private, no-store" }
  });
}
