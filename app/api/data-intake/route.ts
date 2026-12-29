import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { buildImportedStatements } from "@/lib/imported-statements";

export const dynamic = "force-dynamic";

// PostgREST corta cada leitura em 1.000 linhas sem avisar: toda leitura que
// alimenta contagem de pasta pagina até o fim, senão a pasta reflete só a
// primeira página (novembro operacional: 2.469 movimentos viravam Safra · 1).
const PAGE = 1000;

async function readAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

export async function GET(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin", "operator", "viewer"], "finance");
  if (!guard.ok) return guard.response;
  const supabase = guard.ctx.supabase;

  let documents: any[];
  let movements: any[];
  let accounts: any[];
  let batches: any[];
  try {
    documents = await readAll((from, to) =>
      supabase
        .from("organization_documents")
        .select("id, origin_module, document_type, status, original_filename, media_type, file_size_bytes, file_sha256, description, financial_competence, financial_document_role, uploaded_by, uploaded_at")
        .eq("organization_id", organizationId)
        .order("uploaded_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to)
    );
    // Extratos já importados como movimentos (ex.: OFX de novembro) nem
    // sempre têm arquivo arquivado; as pastas refletem esses lotes a partir
    // da base, sem reimportar nem duplicar movimento ou arquivo algum.
    movements = await readAll((from, to) =>
      supabase
        .from("financial_records")
        .select("import_batch_id, account_id, transaction_date")
        .eq("organization_id", organizationId)
        .not("import_batch_id", "is", null)
        .order("transaction_date", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    );
    accounts = await readAll((from, to) =>
      supabase
        .from("financial_accounts")
        .select("id, name, institution, bank_code")
        .eq("organization_id", organizationId)
        .order("id", { ascending: true })
        .range(from, to)
    );
    batches = await readAll((from, to) =>
      supabase
        .from("import_batches")
        .select("id, original_filename, file_sha256")
        .eq("organization_id", organizationId)
        .order("id", { ascending: true })
        .range(from, to)
    );
  } catch (error: any) {
    console.error(JSON.stringify({ event: "data_intake_list_failed", organizationId, code: error?.code }));
    return NextResponse.json({ error: "documents_unavailable" }, { status: 502 });
  }

  const importedStatements = buildImportedStatements({
    movements,
    accounts,
    batches,
    archivedFileSha256: documents.map((d) => d.file_sha256).filter(Boolean)
  });

  return NextResponse.json({ documents, importedStatements }, {
    status: 200,
    headers: { "Cache-Control": "private, no-store" }
  });
}
