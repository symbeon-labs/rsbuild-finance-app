import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireOrgContext } from "@/lib/api/org-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ documentId: string }> }
) {
  const { documentId } = await params;
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  // purpose=process: a tela do Fechamento pede o arquivo para processar.
  // Download comum (Baixar) segue livre; processar OFX sem banco/conta
  // mapeada é recusado aqui, não só no botão desabilitado.
  const forProcessing = new URL(request.url).searchParams.get("purpose") === "process";
  if (!UUID.test(documentId)) return NextResponse.json({ error: "invalid_document" }, { status: 400 });

  const guard = await requireOrgContext(request, organizationId, ["owner", "admin", "operator", "viewer"], "finance");
  if (!guard.ok) return guard.response;

  const { data: document, error } = await guard.ctx.supabase
    .from("organization_documents")
    .select("id, storage_bucket, storage_path, financial_document_role, bank_folder, bank_account_id, bank_mapping_status, file_sha256")
    .eq("id", documentId)
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (error || !document) return NextResponse.json({ error: "document_not_found" }, { status: 404 });

  if (forProcessing && document.financial_document_role === "bank_statement" &&
      (document.bank_mapping_status === "unmapped" ||
       (!document.bank_folder && !document.bank_account_id))) {
    // Hash já importado como lote tem conta de destino provada; sem lote,
    // sem banco/conta mapeada o processamento criaria movimentos órfãos.
    const { data: batch } = document.file_sha256
      ? await guard.ctx.supabase.from("import_batches").select("id")
          .eq("organization_id", organizationId)
          .eq("file_sha256", document.file_sha256).maybeSingle()
      : { data: null };
    if (!batch) {
      return NextResponse.json({
        error: "bank_account_unmapped",
        message: "Banco não mapeado: cadastre a conta deste banco no workspace para processar o OFX."
      }, { status: 422 });
    }
  }

  const admin = createAdminClient();
  const { data, error: signedUrlError } = await admin.storage
    .from(document.storage_bucket)
    .createSignedUrl(document.storage_path, 60, { download: true });

  if (signedUrlError || !data?.signedUrl) {
    console.error(JSON.stringify({ event: "data_intake_signed_url_failed", organizationId, documentId }));
    return NextResponse.json({ error: "document_download_unavailable" }, { status: 502 });
  }

  const { error: eventError } = await admin.from("organization_document_events").insert({
    document_id: documentId,
    organization_id: organizationId,
    actor_id: guard.ctx.userId,
    event_type: "downloaded",
    metadata: { delivery: "signed_url_issued" }
  });
  if (eventError) {
    console.error(JSON.stringify({
      event: "data_intake_download_audit_failed",
      organizationId,
      documentId,
      actorId: guard.ctx.userId,
      code: eventError.code
    }));
    // Fail closed: do not disclose a signed URL when the required audit event
    // cannot be persisted. The unreturned URL expires after 60 seconds.
    return NextResponse.json({ error: "document_download_audit_failed" }, { status: 502 });
  }

  return NextResponse.redirect(data.signedUrl, {
    status: 302,
    headers: { "Cache-Control": "private, no-store" }
  });
}
