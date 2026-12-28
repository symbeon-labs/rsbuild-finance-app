import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin", "operator", "viewer"], "finance");
  if (!guard.ok) return guard.response;

  const { data, error } = await guard.ctx.supabase
    .from("organization_documents")
    .select("id, origin_module, document_type, status, original_filename, media_type, file_size_bytes, file_sha256, description, financial_competence, financial_document_role, uploaded_by, uploaded_at")
    .eq("organization_id", organizationId)
    .order("uploaded_at", { ascending: false })
    .limit(100);

  if (error) {
    console.error(JSON.stringify({ event: "data_intake_list_failed", organizationId, code: error.code }));
    return NextResponse.json({ error: "documents_unavailable" }, { status: 502 });
  }
  // Extratos já importados como movimentos (ex.: OFX de novembro) nem sempre
  // têm arquivo arquivado; as pastas de Documentos refletem esses lotes sem
  // reimportar nem duplicar movimento algum.
  const { data: movements } = await guard.ctx.supabase
    .from("financial_records")
    .select("import_batch_id, account_id, transaction_date")
    .eq("organization_id", organizationId)
    .not("import_batch_id", "is", null)
    .limit(20000);
  const { data: accounts } = await guard.ctx.supabase
    .from("financial_accounts")
    .select("id, name, institution, bank_code")
    .eq("organization_id", organizationId);
  const accountById = new Map((accounts ?? []).map((a: any) => [a.id, a]));
  const batches = new Map<string, any>();
  for (const m of movements ?? []) {
    const key = `${m.import_batch_id}:${m.account_id ?? ""}`;
    const cur = batches.get(key) ?? { batchId: m.import_batch_id, accountId: m.account_id, movements: 0, periodStart: m.transaction_date, periodEnd: m.transaction_date, months: {} as Record<string, number> };
    cur.movements += 1;
    if (m.transaction_date < cur.periodStart) cur.periodStart = m.transaction_date;
    if (m.transaction_date > cur.periodEnd) cur.periodEnd = m.transaction_date;
    const month = String(m.transaction_date).slice(0, 7);
    cur.months[month] = (cur.months[month] ?? 0) + 1;
    batches.set(key, cur);
  }
  const importedStatements = [...batches.values()].map((b) => {
    const account: any = accountById.get(b.accountId);
    const competence = Object.entries(b.months).sort((x: any, y: any) => y[1] - x[1])[0]?.[0] ?? String(b.periodStart).slice(0, 7);
    return { batchId: b.batchId, accountName: account?.name ?? "Conta bancária", institution: account?.institution ?? account?.name ?? "", bankCode: account?.bank_code ?? "", movements: b.movements, periodStart: b.periodStart, periodEnd: b.periodEnd, competence };
  }).sort((a, b) => a.competence.localeCompare(b.competence) || a.accountName.localeCompare(b.accountName));

  return NextResponse.json({ documents: data ?? [], importedStatements }, {
    status: 200,
    headers: { "Cache-Control": "private, no-store" }
  });
}
