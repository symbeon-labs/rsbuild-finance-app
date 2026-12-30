import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAuditEvent } from "@/lib/api/audit";
import { requireOrgContext } from "@/lib/api/org-guard";
import {
  DATA_INTAKE_TYPES,
  MAX_DATA_INTAKE_FILE_BYTES,
  getDataIntakeMediaType,
  validateDataIntakeFile,
  type DataIntakeDocumentType,
  FINANCIAL_DOCUMENT_ROLES,
  parseFinancialCompetence,
  type FinancialDocumentRole
} from "@/lib/data-intake-validation";
import { decodeImportText, parseOfx } from "@/lib/finance";
import { resolveImportSourceIdentity } from "@/lib/bank-identification";
import { canonicalKnownBankFolder } from "@/lib/document-bank-folder";
import { statementCompetence } from "@/lib/document-month-folder";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const BUCKET = "rsbuild-data-intake";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function safeStorageName(fileName: string): string {
  return fileName.normalize("NFKC").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "document";
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "invalid_payload" }, { status: 400 }); }

  const organizationId = String(body.organizationId ?? "");
  const fileName = String(body.fileName ?? "").trim();
  const storagePath = String(body.path ?? "");
  const documentType = String(body.documentType ?? "other");
  const description = typeof body.description === "string" ? body.description.trim().slice(0, 1000) : "";
  const financialCompetenceInput = body.financialCompetence;
  const financialCompetence = financialCompetenceInput == null || financialCompetenceInput === ""
    ? null
    : parseFinancialCompetence(financialCompetenceInput);
  const financialDocumentRoleInput = body.financialDocumentRole;
  const financialDocumentRole = financialDocumentRoleInput == null || financialDocumentRoleInput === ""
    ? null
    : String(financialDocumentRoleInput) as FinancialDocumentRole;

  if (!UUID.test(organizationId) || !fileName || fileName.length > 255 || !UUID.test(storagePath.split("/")[2] ?? "")) {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }
  if (!DATA_INTAKE_TYPES.includes(documentType as DataIntakeDocumentType)) {
    return NextResponse.json({ error: "invalid_document_type" }, { status: 400 });
  }
  if (
    (financialCompetenceInput != null && financialCompetenceInput !== "" && !financialCompetence) ||
    (financialDocumentRoleInput != null && financialDocumentRoleInput !== "" && !FINANCIAL_DOCUMENT_ROLES.includes(financialDocumentRole as FinancialDocumentRole)) ||
    Boolean(financialCompetence) !== Boolean(financialDocumentRole)
  ) {
    return NextResponse.json({ error: "invalid_financial_cycle_metadata" }, { status: 400 });
  }
  const mediaType = getDataIntakeMediaType(fileName);
  if (!mediaType) return NextResponse.json({ error: "unsupported_file_type" }, { status: 415 });
  // Documentos/extrato bancário é só OFX (regra JX): PDF/NF/contrato não
  // entra como bank_statement nem chamando a API direto.
  if (financialDocumentRole === "bank_statement" && !fileName.toLowerCase().endsWith(".ofx")) {
    return NextResponse.json({ error: "bank_statement_must_be_ofx" }, { status: 415 });
  }

  const expectedPath = `${organizationId}/documents/${storagePath.split("/")[2]}/${safeStorageName(fileName)}`;
  if (storagePath !== expectedPath) return NextResponse.json({ error: "invalid_storage_path" }, { status: 400 });

  const guard = await requireOrgContext(request, organizationId, ["owner", "admin", "operator"], "finance");
  if (!guard.ok) return guard.response;

  const admin = createAdminClient();
  const { data: intent, error: intentLookupError } = await admin
    .from("organization_document_upload_intents")
    .select("storage_path, created_by, expected_file_size, expected_media_type, expected_filename, expected_document_type, expected_description, expected_financial_competence, expected_financial_document_role, expires_at, completed_at")
    .eq("organization_id", organizationId)
    .eq("storage_path", storagePath)
    .maybeSingle();
  if (intentLookupError) return NextResponse.json({ error: "upload_intent_check_failed" }, { status: 502 });
  if (!intent || intent.created_by !== guard.ctx.userId) {
    return NextResponse.json({ error: "upload_intent_not_found" }, { status: 404 });
  }
  if (intent.completed_at) return NextResponse.json({ error: "document_already_finalized" }, { status: 409 });
  const expirationGrace = Date.now() - 15 * 60 * 1000;
  if (new Date(intent.expires_at).getTime() < expirationGrace) {
    return NextResponse.json({ error: "upload_intent_expired" }, { status: 410 });
  }
  if (intent.expected_media_type !== mediaType ||
      intent.expected_filename !== fileName ||
      intent.expected_document_type !== documentType ||
      (intent.expected_description ?? "") !== description ||
      (intent.expected_financial_competence ?? null) !== financialCompetence ||
      (intent.expected_financial_document_role ?? null) !== financialDocumentRole) {
    return NextResponse.json({ error: "upload_intent_mismatch" }, { status: 409 });
  }

  const { data: alreadyRegistered, error: pathCheckError } = await admin
    .from("organization_documents")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("storage_path", storagePath)
    .maybeSingle();
  if (pathCheckError) return NextResponse.json({ error: "document_check_failed" }, { status: 502 });
  if (alreadyRegistered) return NextResponse.json({ error: "document_already_finalized" }, { status: 409 });

  const { data: storedFile, error: downloadError } = await admin.storage.from(BUCKET).download(storagePath);
  if (downloadError || !storedFile) {
    return NextResponse.json({ error: "uploaded_object_not_found" }, { status: 404 });
  }
  if (storedFile.size !== Number(intent.expected_file_size)) {
    await admin.storage.from(BUCKET).remove([storagePath]);
    await admin.from("organization_document_upload_intents").delete().eq("storage_path", storagePath);
    return NextResponse.json({ error: "uploaded_size_mismatch" }, { status: 409 });
  }
  if (storedFile.size > MAX_DATA_INTAKE_FILE_BYTES) {
    await admin.storage.from(BUCKET).remove([storagePath]);
    await admin.from("organization_document_upload_intents").delete().eq("storage_path", storagePath);
    return NextResponse.json({ error: "file_too_large" }, { status: 413 });
  }

  const bytes = new Uint8Array(await storedFile.arrayBuffer());
  const validationError = validateDataIntakeFile({ name: fileName, size: storedFile.size, type: mediaType }, bytes);
  if (validationError) {
    await admin.storage.from(BUCKET).remove([storagePath]);
    await admin.from("organization_document_upload_intents").delete().eq("storage_path", storagePath);
    return NextResponse.json({ error: "unsupported_or_invalid_file", message: validationError }, { status: 415 });
  }

  // Banco da pasta resolvido no servidor pelo CONTEÚDO do OFX contra as
  // contas mapeadas da organização — nome do arquivo e declaração do
  // cliente nunca decidem. Sem conta mapeada do banco: recusa sinalizada,
  // nenhuma pasta/conta inventada (lote 5).
  let bankFolder: string | null = null;
  let bankAccountId: string | null = null;
  let bankMappingStatus: "mapped" | "unmapped" | null = null;
  let resolvedCompetence = financialCompetence;
  if (financialDocumentRole === "bank_statement") {
    let parsed: ReturnType<typeof parseOfx> | null = null;
    try { parsed = parseOfx(decodeImportText(bytes), fileName); } catch { parsed = null; }
    const identity = resolveImportSourceIdentity(parsed?.metadata, fileName);
    const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "").replace(/^0+/, "");
    const { data: accounts } = await admin
      .from("financial_accounts")
      .select("id, institution, bank_code, branch_id, external_reference, is_active")
      .eq("organization_id", organizationId)
      .eq("is_active", true);
    const bankAccounts = (accounts ?? []).filter((account: any) =>
      (identity.institutionCode && digits(account.bank_code) === digits(identity.institutionCode)) ||
      (canonicalKnownBankFolder(account.institution) !== null &&
        canonicalKnownBankFolder(account.institution) === canonicalKnownBankFolder(identity.institutionName)));
    if (!parsed?.records.length || bankAccounts.length === 0) {
      await admin.storage.from(BUCKET).remove([storagePath]);
      await admin.from("organization_document_upload_intents").delete().eq("storage_path", storagePath);
      return NextResponse.json({
        error: "bank_account_unmapped",
        message: `Banco ${identity.institutionName} sem conta mapeada neste workspace. Cadastre a conta antes de arquivar o OFX — nenhuma pasta foi inventada.`
      }, { status: 422 });
    }
    const byNumber = identity.accountNumber
      ? bankAccounts.filter((account: any) => {
          const registered = digits(account.external_reference);
          const source = digits(identity.accountNumber);
          return registered && source && (registered === source || source.endsWith(registered) || registered.endsWith(source));
        })
      : [];
    const chosen = byNumber.length === 1 ? byNumber[0] : bankAccounts.length === 1 ? bankAccounts[0] : null;
    bankAccountId = chosen?.id ?? null;
    bankFolder = canonicalKnownBankFolder(chosen?.institution ?? bankAccounts[0].institution) ??
      canonicalKnownBankFolder(identity.institutionName) ??
      canonicalKnownBankFolder(identity.institutionCode);
    bankMappingStatus = "mapped";
    // Competência pelos movimentos do extrato, não pela declaração.
    const competence = statementCompetence(parsed.records.map((r) => r.date));
    if (competence) resolvedCompetence = `${competence}-01`;
  }

  const fileSha256 = createHash("sha256").update(bytes).digest("hex");
  const { data: duplicate, error: duplicateError } = await admin
    .from("organization_documents")
    .select("id, original_filename, uploaded_at")
    .eq("organization_id", organizationId)
    .eq("file_sha256", fileSha256)
    .maybeSingle();

  if (duplicateError) {
    await admin.storage.from(BUCKET).remove([storagePath]);
    await admin.from("organization_document_upload_intents").delete().eq("storage_path", storagePath);
    console.error(JSON.stringify({ event: "data_intake_duplicate_check_failed", organizationId, code: duplicateError.code }));
    return NextResponse.json({ error: "document_check_failed" }, { status: 502 });
  }
  if (duplicate) {
    await admin.storage.from(BUCKET).remove([storagePath]);
    await admin.from("organization_document_upload_intents").delete().eq("storage_path", storagePath);
    return NextResponse.json({ error: "duplicate_document", existingDocument: duplicate }, { status: 409 });
  }

  const { data: document, error: insertError } = await admin
    .from("organization_documents")
    .insert({
      organization_id: organizationId,
      origin_module: "finance",
      document_type: documentType,
      original_filename: fileName,
      storage_bucket: BUCKET,
      storage_path: storagePath,
      media_type: mediaType,
      file_size_bytes: storedFile.size,
      file_sha256: fileSha256,
      description: description || null,
      financial_competence: resolvedCompetence,
      financial_document_role: financialDocumentRole,
      bank_folder: bankFolder,
      bank_account_id: bankAccountId,
      bank_mapping_status: bankMappingStatus,
      uploaded_by: guard.ctx.userId
    })
    .select("id, document_type, status, original_filename, media_type, file_size_bytes, file_sha256, description, financial_competence, financial_document_role, bank_folder, bank_account_id, bank_mapping_status, uploaded_by, uploaded_at")
    .single();

  if (insertError || !document) {
    if (insertError?.code === "23505") {
      const { data: pathOwner } = await admin.from("organization_documents")
        .select("id").eq("organization_id", organizationId).eq("storage_path", storagePath).maybeSingle();
      if (pathOwner) return NextResponse.json({ error: "document_already_finalized" }, { status: 409 });
      await admin.storage.from(BUCKET).remove([storagePath]);
      await admin.from("organization_document_upload_intents").delete().eq("storage_path", storagePath);
      return NextResponse.json({ error: "duplicate_document" }, { status: 409 });
    }
    await admin.storage.from(BUCKET).remove([storagePath]);
    await admin.from("organization_document_upload_intents").delete().eq("storage_path", storagePath);
    console.error(JSON.stringify({ event: "data_intake_metadata_insert_failed", organizationId, code: insertError?.code }));
    return NextResponse.json({ error: "document_registration_failed" }, { status: 502 });
  }

  const { error: eventError } = await admin.from("organization_document_events").insert({
    document_id: document.id,
    organization_id: organizationId,
    actor_id: guard.ctx.userId,
    event_type: "uploaded",
    metadata: {
      document_type: documentType,
      media_type: mediaType,
      file_size_bytes: storedFile.size,
      financial_competence: financialCompetence,
      financial_document_role: financialDocumentRole
    }
  });
  if (eventError) {
    await admin.from("organization_documents").delete().eq("id", document.id).eq("organization_id", organizationId);
    await admin.storage.from(BUCKET).remove([storagePath]);
    await admin.from("organization_document_upload_intents").delete().eq("storage_path", storagePath);
    console.error(JSON.stringify({ event: "data_intake_event_insert_failed", organizationId, code: eventError.code }));
    return NextResponse.json({ error: "document_audit_failed" }, { status: 502 });
  }

  const { error: intentCompleteError } = await admin
    .from("organization_document_upload_intents")
    .update({ completed_at: new Date().toISOString() })
    .eq("organization_id", organizationId)
    .eq("storage_path", storagePath);
  if (intentCompleteError) {
    // A registered document is the source of truth; cleanup also checks this
    // table before ever removing an expired object.
    console.error(JSON.stringify({ event: "data_intake_intent_completion_failed", organizationId, documentId: document.id, code: intentCompleteError.code }));
  }

  await recordAuditEvent({
    organizationId,
    actorId: guard.ctx.userId,
    actorEmail: guard.ctx.userEmail,
    eventType: "document.uploaded",
    entityType: "organization_document",
    entityId: document.id,
    metadata: { documentType, mediaType, fileSizeBytes: storedFile.size, sha256: fileSha256 }
  });

  return NextResponse.json({ document }, {
    status: 201,
    headers: { "Cache-Control": "private, no-store" }
  });
}
