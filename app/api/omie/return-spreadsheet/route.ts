/**
 * POST /api/omie/return-spreadsheet
 * Body: { organizationId, mode: "preview" | "download", side?: "payable" | "receivable" }
 *
 * Planilhas oficiais Omie de devolução (contrato de extração §6): gera o
 * arquivo preenchido a partir das baixas registradas na conciliação e
 * devolve prévia com validação antes do download. Conferência de título
 * já liquidado no Omie nunca vira linha. Gerar o arquivo não é escrita
 * no Omie — importar continua sendo ato do operador.
 */
import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { recordAuditEvent } from "@/lib/api/audit";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  buildReturnPreview,
  classifyReturnItems,
  fillReturnTemplate,
  type ReturnDecisionItem,
  type ReturnSide,
} from "@/lib/omie/return-spreadsheet";
import { loadReturnTemplate } from "@/lib/omie/templates";
import {
  exportFingerprint, fillExportTemplate, type TemplateColumn,
} from "@/lib/export-template";

export const dynamic = "force-dynamic";

type Row = Record<string, unknown>;
const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
const dateOnly = (value: unknown) => text(value)?.slice(0, 10) ?? null;

const PAGE_SIZE = 1000;

/**
 * Lê paginando de verdade: o PostgREST corta a resposta em 1000 linhas
 * mesmo com .limit(10000) — sem range, título vinculado fora da primeira
 * página virava "exceção sem todos os obrigatórios" (QA 2026-12-23).
 */
async function readAll(
  query: (from: number, to: number) =>
    PromiseLike<{ data: unknown; error: { message: string } | null }>
): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await query(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const page = (Array.isArray(data) ? data : []) as Row[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) return rows;
  }
}

/** Busca só os títulos vinculados às baixas/decisões, por id, em lotes. */
async function readTitlesByIds(
  admin: ReturnType<typeof createAdminClient>,
  table: "payable_titles" | "receivable_titles",
  organizationId: string,
  ids: string[]
): Promise<Map<string, Row>> {
  const byId = new Map<string, Row>();
  const unique = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < unique.length; i += 200) {
    const { data, error } = await admin.from(table).select("*")
      .eq("organization_id", organizationId)
      .in("id", unique.slice(i, i + 200));
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as Row[]) byId.set(String(row.id), row);
  }
  return byId;
}

function titleFields(title: Row | undefined, side: ReturnSide) {
  const t = title ?? {};
  return {
    counterpartyName: text(side === "payable" ? t.supplier_name : t.customer_name),
    counterpartyDoc: text(side === "payable" ? t.supplier_document : t.customer_doc),
    category: text(t.category),
    bankAccount: text(t.bank_account),
    amountMinor: num(t.amount_minor) ?? 0,
    issueDate: dateOnly(t.issue_date),
    // Coluna da migration 20270105000000; ausente até aplicar + sincronizar.
    registrationDate: dateOnly(t.registration_date),
    dueDate: dateOnly(t.due_date),
    forecastDate: dateOnly(t.forecast_date),
    documentNumber: text(t.document_number),
    installmentNumber: num(t.installment_number),
    installmentCount: num(t.installment_count),
    integrationCode: text(t.source_reference),
    omieObservation: text(t.omie_observation),
    interestMinor: num(t.settlement_interest_minor),
    fineMinor: num(t.settlement_fine_minor),
    discountMinor: num(t.settlement_discount_minor),
  };
}

async function loadItems(
  admin: ReturnType<typeof createAdminClient>,
  organizationId: string
): Promise<ReturnDecisionItem[]> {
  const [settlements, allocations, decisions] = await Promise.all([
    readAll((from, to) => admin.from("settlements").select("*")
      .eq("organization_id", organizationId).is("reversed_at", null)
      .order("settlement_date", { ascending: true }).order("id").range(from, to)),
    readAll((from, to) => admin.from("payable_payment_allocations").select("*")
      .eq("organization_id", organizationId).eq("status", "confirmed")
      .is("reversed_at", null)
      .order("payment_date", { ascending: true }).order("id").range(from, to)),
    readAll((from, to) => admin.from("reconciliation_decisions").select("*")
      .eq("organization_id", organizationId)
      .in("decision_type", ["manual_match", "erp_match"])
      .order("created_at", { ascending: true }).order("id").range(from, to)),
  ]);
  const [payableById, receivableById] = await Promise.all([
    readTitlesByIds(admin, "payable_titles", organizationId, [
      ...allocations.map((row) => String(row.payable_title_id ?? "")),
      ...decisions.map((row) => String(row.payable_title_id ?? "")),
    ]),
    readTitlesByIds(admin, "receivable_titles", organizationId, [
      ...settlements.map((row) => String(row.receivable_title_id ?? "")),
      ...decisions.map((row) => String(row.receivable_title_id ?? "")),
    ]),
  ]);
  const items: ReturnDecisionItem[] = [];

  for (const settlement of settlements) {
    const title = receivableById.get(String(settlement.receivable_title_id));
    const fields = titleFields(title, "receivable");
    items.push({
      decisionKey: `settlement:${settlement.id}`,
      side: "receivable",
      kind: "baixa",
      ...fields,
      settlementDate: dateOnly(settlement.settlement_date),
      settlementAmountMinor: num(settlement.amount_minor),
      reconciliationDate: dateOnly(settlement.created_at),
      observation: text(settlement.observation) ?? fields.omieObservation,
      documentType: null,
      titleLinked: Boolean(title),
    });
  }
  for (const allocation of allocations) {
    const title = payableById.get(String(allocation.payable_title_id));
    const fields = titleFields(title, "payable");
    items.push({
      decisionKey: `allocation:${allocation.id}`,
      side: "payable",
      kind: "baixa",
      ...fields,
      settlementDate: dateOnly(allocation.payment_date),
      settlementAmountMinor: num(allocation.amount_minor),
      reconciliationDate: dateOnly(allocation.created_at),
      observation: text(allocation.observation) ?? fields.omieObservation,
      documentType: null,
      titleLinked: Boolean(title),
    });
  }
  // Decisão sem baixa registrada = conferência (exato já liquidado no
  // Omie): entra na prévia como excluída, nunca como linha de baixa.
  const settledRecordIds = new Set([
    ...settlements.map((row) => String(row.financial_record_id ?? "")),
    ...allocations.map((row) => String(row.financial_record_id ?? "")),
  ]);
  for (const decision of decisions) {
    if (settledRecordIds.has(String(decision.financial_record_id ?? ""))) continue;
    const side: ReturnSide = decision.payable_title_id ? "payable" : "receivable";
    const title = side === "payable"
      ? payableById.get(String(decision.payable_title_id))
      : receivableById.get(String(decision.receivable_title_id));
    if (!title) continue;
    const fields = titleFields(title, side);
    items.push({
      decisionKey: `decision:${decision.id}`,
      side,
      kind: "conferencia",
      ...fields,
      settlementDate: null,
      settlementAmountMinor: null,
      reconciliationDate: dateOnly(decision.created_at),
      observation: fields.omieObservation,
      documentType: null,
    });
  }
  return items;
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const organizationId = String(body?.organizationId ?? "");
  const guard = await requireOrgContext(
    request, organizationId, ["owner", "admin", "operator"], "reconciliation");
  if (!guard.ok) return guard.response;

  const mode = body?.mode === "download" ? "download" : "preview";
  const side: ReturnSide = body?.side === "payable" ? "payable" : "receivable";
  const templateId = typeof body?.templateId === "string" && body.templateId
    ? body.templateId : null;
  const confirmRegenerate = body?.confirmRegenerate === true;
  const admin = createAdminClient();

  let items: ReturnDecisionItem[];
  try {
    items = await loadItems(admin, organizationId);
  } catch (error) {
    return NextResponse.json(
      { error: "return_spreadsheet_load_failed",
        detail: error instanceof Error ? error.message.slice(0, 200) : "erro desconhecido" },
      { status: 502, headers: { "Cache-Control": "no-store" } });
  }

  const preview = buildReturnPreview(items);
  const classifiedAll = classifyReturnItems(items);
  const sideRows = classifiedAll.valid.filter((item) => item.side === side);

  // Modelo da empresa (opcional) ou Omie padrão embutido.
  let templateKey = `omie:${side}`;
  let companyTemplate: {
    buffer: Buffer; sheetName: string; headerRow: number;
    columns: TemplateColumn[]; name: string; version: number;
  } | null = null;
  {
    // Sem escolha manual, exporta no modelo ativo salvo do workspace para
    // este lado (pagar/receber); Omie embutido só se não houver modelo ativo.
    let tplQuery = admin
      .from("organization_export_templates")
      .select("*").eq("organization_id", organizationId).eq("side", side);
    tplQuery = templateId ? tplQuery.eq("id", templateId) : tplQuery.eq("is_active", true);
    const { data: tpl, error: tplError } = await tplQuery
      .order("version", { ascending: false }).limit(1).maybeSingle();
    if (templateId && (tplError || !tpl)) {
      return NextResponse.json(
        { error: "export_template_not_found",
          detail: "Modelo não encontrado para este workspace/lado — confira em Modelos de exportação." },
        { status: 422, headers: { "Cache-Control": "no-store" } });
    }
    if (tpl) {
    const { data: stored, error: dlError } = await admin.storage
      .from(String(tpl.storage_bucket)).download(String(tpl.storage_path));
    if (dlError || !stored) {
      return NextResponse.json(
        { error: "export_template_file_missing",
          detail: "Arquivo do modelo não acessível no armazenamento." },
        { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    companyTemplate = {
      buffer: Buffer.from(await stored.arrayBuffer()),
      sheetName: String(tpl.sheet_name), headerRow: Number(tpl.header_row),
      columns: (tpl.columns ?? []) as TemplateColumn[],
      name: String(tpl.name), version: Number(tpl.version),
    };
    templateKey = `template:${tpl.id}:v${tpl.version}`;
    }
  }

  // Trava de reimportação: mesmo lote + mesmo modelo já gerado antes.
  const fingerprint = exportFingerprint(
    side, templateKey, sideRows.map((row) => row.decisionKey));
  const { data: priorGeneration } = await admin
    .from("organization_export_generations")
    .select("id, rows, created_at")
    .eq("organization_id", organizationId).eq("fingerprint", fingerprint)
    .maybeSingle();
  const alreadyGenerated = priorGeneration
    ? { rows: Number(priorGeneration.rows), at: String(priorGeneration.created_at) }
    : null;

  if (mode === "preview") {
    return NextResponse.json(
      { ok: true, preview, templateKey, alreadyGenerated },
      { status: 200, headers: { "Cache-Control": "no-store" } });
  }
  if (alreadyGenerated && !confirmRegenerate) {
    return NextResponse.json(
      { error: "export_already_generated",
        detail: `Este lote já foi gerado neste modelo (${alreadyGenerated.rows} linha(s) em ${alreadyGenerated.at.slice(0, 10)}). Importar de novo no ERP duplica — confirme explicitamente para gerar outra vez.`,
        preview, alreadyGenerated },
      { status: 409, headers: { "Cache-Control": "no-store" } });
  }

  const rows = sideRows;
  if (!rows.length) {
    return NextResponse.json(
      { error: "no_valid_rows",
        detail: "Nenhuma linha válida para gerar: confira as exceções na prévia.",
        preview },
      { status: 422, headers: { "Cache-Control": "no-store" } });
  }

  let file: Buffer;
  try {
    file = companyTemplate
      ? fillExportTemplate(companyTemplate.buffer, companyTemplate, rows)
      : fillReturnTemplate(loadReturnTemplate(side), rows);
  } catch (error) {
    return NextResponse.json(
      { error: "return_spreadsheet_template_failed",
        detail: error instanceof Error ? error.message.slice(0, 200) : "erro desconhecido" },
      { status: 500, headers: { "Cache-Control": "no-store" } });
  }

  // Registra a geração (trava de reimportação); tabela ausente não
  // derruba a exportação Omie padrão, só perde a trava até a migration.
  await admin.from("organization_export_generations").upsert({
    organization_id: organizationId, side, template_key: templateKey,
    fingerprint, decision_keys: rows.map((row) => row.decisionKey),
    rows: rows.length, created_by: guard.ctx.userId,
  }, { onConflict: "organization_id,fingerprint" });

  await recordAuditEvent({
    organizationId,
    actorId: guard.ctx.userId,
    actorEmail: guard.ctx.userEmail,
    eventType: "omie.return_spreadsheet_generated",
    entityType: "settlement_batch",
    entityId: `return-${side}-${new Date().toISOString().slice(0, 10)}`,
    metadata: {
      side, templateKey, fingerprint,
      rows: rows.length,
      totalAmountMinor: preview.sides[side].totalAmountMinor,
      exceptions: preview.sides[side].exceptions.length,
      excludedConferences: preview.sides[side].excludedConferences,
      decisionKeys: rows.map((row) => row.decisionKey),
    },
  });

  const filename = companyTemplate
    ? `${companyTemplate.name.replace(/[^\w-]+/g, "_")}_v${companyTemplate.version}_preenchida_${new Date().toISOString().slice(0, 10)}.xlsx`
    : side === "payable"
    ? `Omie_Contas_Pagar_preenchida_${new Date().toISOString().slice(0, 10)}.xlsx`
    : `Omie_Contas_Receber_preenchida_${new Date().toISOString().slice(0, 10)}.xlsx`;
  return new Response(new Uint8Array(file), {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
