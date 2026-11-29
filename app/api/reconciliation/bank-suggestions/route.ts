import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { suggestBankTitleMatches, type BankMovement, type FinancialTitle } from "@/lib/bank-title-reconciliation";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 1000;

async function readAll(queryFactory: () => any) {
  const rows: any[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await queryFactory().range(offset, offset + PAGE_SIZE - 1);
    if (error) return { data: null as any[] | null, error };
    const page = data ?? [];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return { data: rows, error: null };
  }
}

export async function GET(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(request, organizationId,
    ["owner", "admin", "operator", "viewer"], ["finance", "reconciliation"]);
  if (!guard.ok) return guard.response;
  const { supabase } = guard.ctx;

  const [movementResult, payableResult, receivableResult, allocationResult, settlementResult] = await Promise.all([
    readAll(() => supabase.from("financial_records")
      .select("id,transaction_date,description,amount_minor,direction,source_record_id,status")
      .eq("organization_id", organizationId).eq("status", "pendente")
      .order("transaction_date", { ascending: true })),
    readAll(() => supabase.from("payable_titles")
      .select("id,supplier_name,document_number,due_date,amount_minor,paid_amount_minor,balance_minor,status")
      .eq("organization_id", organizationId).in("status", ["open", "partially_paid"])
      .order("due_date", { ascending: true })),
    readAll(() => supabase.from("receivable_titles")
      .select("id,customer_name,document_number,due_date,amount_minor,paid_amount_minor,balance_minor,status,category")
      .eq("organization_id", organizationId).is("legacy_migrated_at", null)
      .neq("category", "payable").in("status", ["pendente", "parcial"])
      .order("due_date", { ascending: true })),
    readAll(() => supabase.from("payable_payment_allocations")
      .select("financial_record_id,amount_minor,status")
      .eq("organization_id", organizationId).eq("status", "confirmed")),
    readAll(() => supabase.from("settlements")
      .select("source_record_id,amount_minor,status")
      .eq("organization_id", organizationId).eq("status", "confirmed"))
  ]);

  const failed = [movementResult, payableResult, receivableResult, allocationResult, settlementResult]
    .find(result => result.error);
  if (failed) {
    console.error(JSON.stringify({ event: "bank_title_suggestions_read_failed", organizationId,
      code: failed.error?.code ?? "unknown" }));
    return NextResponse.json({ error: "reconciliation_unavailable" }, { status: 502 });
  }

  const usedByRecord = new Map<string, number>();
  for (const allocation of allocationResult.data ?? []) {
    if (allocation.financial_record_id) {
      usedByRecord.set(allocation.financial_record_id,
        (usedByRecord.get(allocation.financial_record_id) ?? 0) + Number(allocation.amount_minor));
    }
  }
  const usedBySource = new Map<string, number>();
  for (const settlement of settlementResult.data ?? []) {
    if (settlement.source_record_id) {
      usedBySource.set(settlement.source_record_id,
        (usedBySource.get(settlement.source_record_id) ?? 0) + Number(settlement.amount_minor));
    }
  }

  const movements: BankMovement[] = (movementResult.data ?? []).map((row: any) => {
    const used = usedByRecord.get(row.id) ?? usedBySource.get(row.source_record_id ?? "") ?? 0;
    return { id: row.id, transactionDate: row.transaction_date, description: row.description,
      amountMinor: Number(row.amount_minor), direction: row.direction as BankMovement["direction"],
      sourceRecordId: row.source_record_id, availableMinor: Math.max(0, Number(row.amount_minor) - used) };
  }).filter(row => row.availableMinor > 0);

  const titles: FinancialTitle[] = [
    ...(payableResult.data ?? []).map((row: any) => ({
      id: row.id, direction: "payable" as const, counterparty: row.supplier_name,
      documentNumber: row.document_number, dueDate: row.due_date, amountMinor: Number(row.amount_minor),
      remainingMinor: Math.max(0, Number(row.balance_minor ?? (row.amount_minor - row.paid_amount_minor)))
    })),
    ...(receivableResult.data ?? []).map((row: any) => ({
      id: row.id, direction: "receivable" as const, counterparty: row.customer_name,
      documentNumber: row.document_number, dueDate: row.due_date, amountMinor: Number(row.amount_minor),
      remainingMinor: Math.max(0, Number(row.balance_minor ?? (row.amount_minor - row.paid_amount_minor)))
    }))
  ];

  const suggestions = suggestBankTitleMatches(titles, movements);
  return NextResponse.json({
    suggestions,
    summary: {
      titlesConsidered: titles.length,
      movementsAvailable: movements.length,
      exact: suggestions.filter(x => x.status === "exact").length,
      probable: suggestions.filter(x => x.status === "probable").length,
      partial: suggestions.filter(x => x.status === "partial").length,
      grouped: suggestions.filter(x => x.status === "grouped").length,
      ambiguous: suggestions.filter(x => x.status === "ambiguous").length
    },
    confirmationRequired: true,
    automaticSettlement: false
  }, { headers: { "Cache-Control": "private, no-store" } });
}
