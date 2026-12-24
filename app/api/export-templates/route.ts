/**
 * Modelos de planilha de exportação da empresa (governança).
 * GET  ?organizationId=            lista modelos do workspace
 * POST multipart: organizationId, side, name?, mapping? (JSON letra->campo),
 *      file (.xlsx)                detecta cabeçalho, valida mapeamento,
 *                                   versiona e ativa o modelo
 * Sem a migration 20270108000000, responde indisponível — a exportação
 * Omie padrão não depende disto. Nada aqui escreve no ERP.
 */
import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { recordAuditEvent } from "@/lib/api/audit";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  detectExportTemplate,
  validateMapping,
  EXPORT_FIELD_LABELS,
  EXPORT_FIELDS,
} from "@/lib/export-template";

export const dynamic = "force-dynamic";
const BUCKET = "rsbuild-data-intake";
const MAX_BYTES = 5 * 1024 * 1024;

function unavailable(detail: string) {
  return NextResponse.json(
    { error: "export_templates_unavailable",
      detail: `Modelos da empresa indisponíveis — migration pendente ou armazenamento inacessível. ${detail}` },
    { status: 503, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(
    request, organizationId, ["owner", "admin", "operator"], "reconciliation");
  if (!guard.ok) return guard.response;
  const admin = createAdminClient();
  const { data, error } = await admin.from("organization_export_templates")
    .select("id, side, name, version, file_name, header_row, columns, is_active, created_at")
    .eq("organization_id", organizationId)
    .order("side").order("version", { ascending: false });
  if (error) return unavailable(error.message.slice(0, 160));
  return NextResponse.json(
    { ok: true, templates: data ?? [], fields: EXPORT_FIELDS,
      fieldLabels: EXPORT_FIELD_LABELS },
    { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const organizationId = String(form?.get("organizationId") ?? "");
  const guard = await requireOrgContext(
    request, organizationId, ["owner", "admin"], "reconciliation");
  if (!guard.ok) return guard.response;

  const side = form?.get("side") === "payable" ? "payable" : "receivable";
  const file = form?.get("file");
  if (!(file instanceof File) || !/\.xlsx$/i.test(file.name)) {
    return NextResponse.json(
      { error: "invalid_template_file", detail: "Envie o modelo do ERP em .xlsx." },
      { status: 422 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json(
      { error: "template_too_large", detail: "Modelo acima de 5 MB." },
      { status: 422 });
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  let detected;
  try {
    detected = detectExportTemplate(buffer);
  } catch (error) {
    return NextResponse.json(
      { error: "template_detection_failed",
        detail: error instanceof Error ? error.message : "cabeçalho não detectado" },
      { status: 422 });
  }
  let mapping: Record<string, string | null> = {};
  try {
    mapping = JSON.parse(String(form?.get("mapping") ?? "{}")) as typeof mapping;
  } catch { /* mapeamento proposto vale */ }
  const validated = validateMapping(detected.columns, mapping);
  if (validated.errors.length) {
    return NextResponse.json(
      { error: "template_mapping_invalid", detail: validated.errors.join(" "),
        detected: { ...detected, columns: validated.columns } },
      { status: 422 });
  }

  const admin = createAdminClient();
  const { data: existing, error: listError } = await admin
    .from("organization_export_templates")
    .select("version").eq("organization_id", organizationId).eq("side", side)
    .order("version", { ascending: false }).limit(1);
  if (listError) return unavailable(listError.message.slice(0, 160));
  const version = (existing?.[0]?.version ?? 0) + 1;
  const storagePath =
    `export-templates/${organizationId}/${side}/v${version}-${Date.now()}.xlsx`;
  const { error: uploadError } = await admin.storage.from(BUCKET)
    .upload(storagePath, buffer, {
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      upsert: false,
    });
  if (uploadError) return unavailable(uploadError.message.slice(0, 160));

  await admin.from("organization_export_templates")
    .update({ is_active: false })
    .eq("organization_id", organizationId).eq("side", side).eq("is_active", true);
  const name = String(form?.get("name") ?? "").trim() || file.name.replace(/\.xlsx$/i, "");
  const { data: inserted, error: insertError } = await admin
    .from("organization_export_templates")
    .insert({
      organization_id: organizationId, side, name, version,
      file_name: file.name, storage_bucket: BUCKET, storage_path: storagePath,
      sheet_name: detected.sheetName, header_row: detected.headerRow,
      columns: validated.columns, is_active: true,
      created_by: guard.ctx.userId,
    })
    .select("id, side, name, version, file_name, header_row, columns, is_active, created_at")
    .single();
  if (insertError) {
    await admin.storage.from(BUCKET).remove([storagePath]);
    return unavailable(insertError.message.slice(0, 160));
  }
  await recordAuditEvent({
    organizationId, actorId: guard.ctx.userId, actorEmail: guard.ctx.userEmail,
    eventType: "export_template.registered", entityType: "export_template",
    entityId: String(inserted.id),
    metadata: { side, version, name, headerRow: detected.headerRow,
      columns: validated.columns.length },
  });
  return NextResponse.json(
    { ok: true, template: inserted,
      detected: { ...detected, columns: validated.columns } },
    { status: 201, headers: { "Cache-Control": "no-store" } });
}
