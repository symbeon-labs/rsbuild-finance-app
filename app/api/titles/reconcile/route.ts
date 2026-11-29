import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { reconcileTitles, type ExistingTitle, type TitleCandidate } from "@/lib/title-reconciliation";

export const dynamic = "force-dynamic";
const MAX_BATCH = 5000;

export async function POST(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(request, organizationId,
    ["owner", "admin", "operator", "viewer"], ["finance", "reconciliation"]);
  if (!guard.ok) return guard.response;

  let body: { titles?: TitleCandidate[] };
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }
  const titles = Array.isArray(body?.titles) ? body.titles : [];
  if (!titles.length || titles.length > MAX_BATCH) {
    return NextResponse.json({ error: "invalid_titles_payload" }, { status: 400 });
  }
  const valid = titles.every(title =>
    title && (title.direction === "receivable" || title.direction === "payable") &&
    typeof title.counterparty === "string" && title.counterparty.trim().length > 0 &&
    typeof title.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(title.dueDate) &&
    Number.isSafeInteger(title.amountMinor) && title.amountMinor > 0
  );
  if (!valid) return NextResponse.json({ error: "invalid_titles_payload" }, { status: 422 });

  const { supabase } = guard.ctx;
  // Paginação explícita: evita reconciliar contra apenas os primeiros 5.000 títulos.
  async function readAll<T>(table: "receivable_titles" | "payable_titles", columns: string[]) {
    const pageSize = 1000;
    const rows: T[] = [];
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await supabase.from(table)
        .select(columns.join(","))
        .eq("organization_id", organizationId)
        .order("id", { ascending: true })
        .range(offset, offset + pageSize - 1);
      if (error) return { data: null as T[] | null, error };
      const page = (data ?? []) as T[];
      rows.push(...page);
      if (page.length < pageSize) return { data: rows, error: null };
    }
  }
  const [{ data: receivables, error: receivableError }, { data: payables, error: payableError }] = await Promise.all([
    readAll<any>("receivable_titles", ["id", "document_number", "customer_name", "customer_doc", "amount_minor", "due_date", "category"]),
    readAll<any>("payable_titles", ["id", "document_number", "supplier_name", "supplier_document", "amount_minor", "due_date"])
  ]);
  if (receivableError || payableError) {
    console.error(JSON.stringify({ event: "title_reconciliation_read_failed", organizationId,
      code: receivableError?.code ?? payableError?.code ?? "unknown" }));
    return NextResponse.json({ error: "reconciliation_unavailable" }, { status: 502 });
  }
  const existing: ExistingTitle[] = [
    ...(receivables ?? []).map((row: any) => ({
      id: row.id, direction: row.category === "payable" ? "payable" as const : "receivable" as const, documentNumber: row.document_number,
      counterparty: row.customer_name, counterpartyDocument: row.customer_doc,
      amountMinor: Number(row.amount_minor), dueDate: row.due_date
    })),
    ...(payables ?? []).map((row: any) => ({
      id: row.id, direction: "payable" as const, documentNumber: row.document_number,
      counterparty: row.supplier_name, counterpartyDocument: row.supplier_document,
      amountMinor: Number(row.amount_minor), dueDate: row.due_date
    }))
  ];
  const result = reconcileTitles(titles, existing);
  return NextResponse.json(result, { status: 200, headers: { "Cache-Control": "private, no-store" } });
}
