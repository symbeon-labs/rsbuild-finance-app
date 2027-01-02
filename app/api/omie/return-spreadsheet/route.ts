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
import { resolveActors } from "@/lib/api/actor-names";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  activeReturnDecisions,
  buildReturnObservation,
  buildReturnPreview,
  classifyReturnItems,
  decisionEvidenceTitleIds,
  exactOmieAccountName,
  fillReturnTemplate,
  omieTitleStatusFromNotes,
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

async function readRowsByIds(
  admin: ReturnType<typeof createAdminClient>,
  table: string,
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

function movementAccountLabel(account: Row | undefined): string | null {
  if (!account) return null;
  const parts = [
    text(account.institution) ?? text(account.name),
    text(account.branch_id) ? `ag. ${text(account.branch_id)}` : null,
    text(account.external_reference) ? `conta ${text(account.external_reference)}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

function titleFields(title: Row | undefined, side: ReturnSide) {
  const t = title ?? {};
  return {
    counterpartyName: text(side === "payable" ? t.supplier_name : t.customer_name),
    counterpartyDoc: text(side === "payable" ? t.supplier_document : t.customer_doc),
    category: text(t.category),
    bankAccount: exactOmieAccountName(text(t.bank_account)),
    amountMinor: num(t.amount_minor) ?? 0,
    issueDate: dateOnly(t.issue_date),
    // Coluna da migration 20270105000000; ausente até aplicar + sincronizar.
    registrationDate: dateOnly(t.registration_date),
    dueDate: dateOnly(t.due_date),
    forecastDate: dateOnly(t.forecast_date),
    documentNumber: text(t.document_number),
    installmentNumber: num(t.installment_number),
    installmentCount: num(t.installment_count),
    // Só o código de integração real; source_reference é o id interno
    // do Omie e reutilizá-lo aqui fingiria uma chave externa.
    integrationCode: text(t.integration_code),
    titleSourceSystem: text(t.source_system),
    titleStatus: text(t.status),
    titleOmieStatus: omieTitleStatusFromNotes(text(t.notes)),
    omieObservation: text(t.omie_observation),
    interestMinor: num(t.settlement_interest_minor),
    fineMinor: num(t.settlement_fine_minor),
    discountMinor: num(t.settlement_discount_minor),
  };
}

async function loadItems(
  admin: ReturnType<typeof createAdminClient>,
  organizationId: string,
  exportedKeys: Set<string>
): Promise<ReturnDecisionItem[]> {
  const [settlements, allocations, decisionHistory, reversedSettlements, reversedAllocations] = await Promise.all([
    readAll((from, to) => admin.from("settlements").select("*")
      .eq("organization_id", organizationId).is("reversed_at", null)
      .order("settlement_date", { ascending: true }).order("id").range(from, to)),
    readAll((from, to) => admin.from("payable_payment_allocations").select("*")
      .eq("organization_id", organizationId).eq("status", "confirmed")
      .is("reversed_at", null)
      .order("payment_date", { ascending: true }).order("id").range(from, to)),
    // Histórico COMPLETO, incluindo unmatch: filtrar só matches contava
    // conferência já desfeita/rematch antigo (800 históricas, 417
    // vigentes). A última decisão de cada movimento manda.
    readAll((from, to) => admin.from("reconciliation_decisions").select("*")
      .eq("organization_id", organizationId)
      .order("decision_sequence", { ascending: false }).order("id").range(from, to)),
    // Baixas estornadas: título cuja baixa anterior foi exportada e
    // depois estornada — a re-baixa (id/chave novos) é o mesmo fato já
    // emitido e a prévia a trata como já exportada, não como linha nova.
    readAll((from, to) => admin.from("settlements").select("id,receivable_title_id")
      .eq("organization_id", organizationId).eq("status", "estornada")
      .order("id").range(from, to)),
    readAll((from, to) => admin.from("payable_payment_allocations").select("id,payable_title_id")
      .eq("organization_id", organizationId).eq("status", "reversed")
      .order("id").range(from, to)),
  ]);
  const reemissionTitleIds = new Set<string>([
    ...reversedSettlements
      .filter((row) => exportedKeys.has(`settlement:${row.id}`))
      .map((row) => String(row.receivable_title_id ?? "")),
    ...reversedAllocations
      .filter((row) => exportedKeys.has(`allocation:${row.id}`))
      .map((row) => String(row.payable_title_id ?? "")),
  ].filter(Boolean));
  // Componente da linha manda quando existe (rateado na baixa com
  // composição): o total do título repetido em cada linha duplicaria
  // juros/multa/desconto no retorno. Linha legada (0) mantém o título.
  const rowComponents = (row: Row, fields: ReturnType<typeof titleFields>) => {
    const interest = num(row.interest_minor) ?? 0;
    const fine = num(row.fine_minor) ?? 0;
    const discount = num(row.discount_minor) ?? 0;
    return interest + fine + discount > 0
      ? { interestMinor: interest || null, fineMinor: fine || null, discountMinor: discount || null }
      : { interestMinor: fields.interestMinor, fineMinor: fields.fineMinor, discountMinor: fields.discountMinor };
  };
  const decisions = activeReturnDecisions(decisionHistory);
  const [payableById, receivableById] = await Promise.all([
    readTitlesByIds(admin, "payable_titles", organizationId, [
      ...allocations.map((row) => String(row.payable_title_id ?? "")),
      // Conjunto de conferência (DDA N:1): todos os títulos do conjunto,
      // não só o primário — a contagem expande título a título.
      ...decisions.filter((row) => row.payable_title_id)
        .flatMap((row) => decisionEvidenceTitleIds(row)),
    ]),
    readTitlesByIds(admin, "receivable_titles", organizationId, [
      ...settlements.map((row) => String(row.receivable_title_id ?? "")),
      ...decisions.filter((row) => !row.payable_title_id)
        .flatMap((row) => decisionEvidenceTitleIds(row)),
    ]),
  ]);
  const movementIds = [
    ...settlements.map((row) => String(row.financial_record_id ?? "")),
    ...allocations.map((row) => String(row.financial_record_id ?? "")),
  ];
  const movementsById = await readRowsByIds(
    admin, "financial_records", organizationId, movementIds);
  const accountsById = await readRowsByIds(
    admin, "financial_accounts", organizationId,
    [...movementsById.values()].map((row) => String(row.account_id ?? "")));
  const actorsById = await resolveActors(admin, organizationId, [
    ...settlements.map((row) => text(row.created_by)),
    ...allocations.map((row) => text(row.created_by)),
  ]);
  const justificationByMovementTitle = new Map<string, string>();
  for (const decision of decisions) {
    const justification = text(decision.justification);
    if (!justification) continue;
    const titleId = String(decision.payable_title_id ?? decision.receivable_title_id ?? "");
    justificationByMovementTitle.set(
      `${String(decision.financial_record_id ?? "")}:${titleId}`, justification);
  }
  const trailObservation = (input: {
    existing: string | null;
    movementId: string;
    titleId: string;
    counterpartyName: string | null;
    counterpartyDoc: string | null;
    actorId: string | null;
    confirmedAt: string | null;
    decisionKey: string;
  }) => {
    const movement = movementsById.get(input.movementId);
    return buildReturnObservation({
      existing: input.existing,
      movementDescription: text(movement?.description),
      movementDate: dateOnly(movement?.transaction_date),
      movementAccount: movementAccountLabel(
        accountsById.get(String(movement?.account_id ?? ""))),
      counterpartyName: input.counterpartyName,
      counterpartyDoc: input.counterpartyDoc,
      justification: justificationByMovementTitle.get(`${input.movementId}:${input.titleId}`),
      actorLabel: input.actorId ? actorsById.get(input.actorId)?.label : null,
      confirmedAt: input.confirmedAt,
      decisionKey: input.decisionKey,
    });
  };
  const items: ReturnDecisionItem[] = [];

  for (const settlement of settlements) {
    const title = receivableById.get(String(settlement.receivable_title_id));
    const fields = titleFields(title, "receivable");
    items.push({
      decisionKey: `settlement:${settlement.id}`,
      side: "receivable",
      kind: "baixa",
      ...fields,
      ...rowComponents(settlement, fields),
      settlementDate: dateOnly(settlement.settlement_date),
      settlementAmountMinor: num(settlement.amount_minor),
      reconciliationDate: dateOnly(settlement.created_at),
      observation: trailObservation({
        existing: text(settlement.observation) ?? fields.omieObservation,
        movementId: String(settlement.financial_record_id ?? ""),
        titleId: String(settlement.receivable_title_id ?? ""),
        counterpartyName: fields.counterpartyName,
        counterpartyDoc: fields.counterpartyDoc,
        actorId: text(settlement.created_by),
        confirmedAt: dateOnly(settlement.created_at),
        decisionKey: `settlement:${settlement.id}`,
      }),
      documentType: text(title?.document_type_code),
      titleLinked: Boolean(title),
      alreadyExported: exportedKeys.has(`settlement:${settlement.id}`)
        || reemissionTitleIds.has(String(settlement.receivable_title_id ?? "")),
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
      ...rowComponents(allocation, fields),
      settlementDate: dateOnly(allocation.payment_date),
      settlementAmountMinor: num(allocation.amount_minor),
      reconciliationDate: dateOnly(allocation.created_at),
      observation: trailObservation({
        existing: text(allocation.observation) ?? fields.omieObservation,
        movementId: String(allocation.financial_record_id ?? ""),
        titleId: String(allocation.payable_title_id ?? ""),
        counterpartyName: fields.counterpartyName,
        counterpartyDoc: fields.counterpartyDoc,
        actorId: text(allocation.created_by),
        confirmedAt: dateOnly(allocation.created_at),
        decisionKey: `allocation:${allocation.id}`,
      }),
      documentType: text(title?.document_type_code),
      titleLinked: Boolean(title),
      alreadyExported: exportedKeys.has(`allocation:${allocation.id}`)
        || reemissionTitleIds.has(String(allocation.payable_title_id ?? "")),
    });
  }
  // Decisão sem baixa registrada só é conferência quando o título está
  // de fato liquidado (status real); título aberto/parcial é baixa
  // pendente de execução — exceção nomeada, nunca linha nem conferência
  // silenciosa. Conferência com baixa do mesmo movimento já entrou como
  // baixa acima e não se repete aqui.
  const settledRecordIds = new Set([
    ...settlements.map((row) => String(row.financial_record_id ?? "")),
    ...allocations.map((row) => String(row.financial_record_id ?? "")),
  ]);
  for (const decision of decisions) {
    if (settledRecordIds.has(String(decision.financial_record_id ?? ""))) continue;
    const side: ReturnSide = decision.payable_title_id ? "payable" : "receivable";
    // Conjunto conta expandido: um item por título de evidence_title_ids
    // (conferência/exceção de cada um), nunca 1 pelo movimento inteiro.
    const titleIds = decisionEvidenceTitleIds(decision);
    for (const titleId of titleIds) {
      const title = side === "payable"
        ? payableById.get(titleId)
        : receivableById.get(titleId);
      const decisionKey = titleIds.length > 1
        ? `decision:${decision.id}:${titleId}`
        : `decision:${decision.id}`;
      if (!title) {
        // Título da evidência fora do registro local não some da conta:
        // exceção nomeada, conferência não se declara completa sem ele.
        items.push({
          decisionKey,
          side,
          kind: "pendente_baixa",
          ...titleFields(undefined, side),
          settlementDate: null,
          settlementAmountMinor: null,
          reconciliationDate: dateOnly(decision.created_at),
          observation: null,
          documentType: null,
          exceptionReason: "Título da evidência de conferência não encontrado no registro local — ressincronize os títulos; sem ele a conferência do conjunto não está completa.",
        });
        continue;
      }
      const fields = titleFields(title, side);
      const settledTitle = fields.titleStatus === "paid" || fields.titleStatus === "baixado";
      items.push({
        decisionKey,
        side,
        kind: settledTitle ? "conferencia" : "pendente_baixa",
        ...fields,
        settlementDate: null,
        settlementAmountMinor: null,
        reconciliationDate: dateOnly(decision.created_at),
        observation: fields.omieObservation,
        documentType: null,
      });
    }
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
  // Confirmação de regeração é escopada ao lote confirmado: decisionKeys
  // + fingerprint devolvidos no 409. `confirmRegenerate` sozinho (sem
  // escopo, ou com lote mudado desde a confirmação) não libera nada —
  // baixa exportada fora do lote confirmado nunca reentra de carona.
  const regenerateDecisionKeys = Array.isArray(body?.regenerateDecisionKeys)
    && body.regenerateDecisionKeys.length <= 5000
    ? [...new Set(body.regenerateDecisionKeys.filter(
        (value: unknown): value is string =>
          typeof value === "string" && value.length > 0))].sort()
    : null;
  const regenerateFingerprint = typeof body?.regenerateFingerprint === "string"
    ? body.regenerateFingerprint : null;
  const admin = createAdminClient();

  // Marca já-exportado por decisão (anti-dupla geração): leitura falhou
  // = não gera. Fail-closed — sem a marca, baixa antiga reentraria.
  let exportedKeys: Set<string>;
  try {
    const claimed = await readAll((from, to) => admin
      .from("organization_exported_decisions").select("decision_key")
      .eq("organization_id", organizationId)
      .order("decision_key").range(from, to));
    exportedKeys = new Set(claimed.map((row) => String(row.decision_key)));
  } catch (error) {
    return NextResponse.json(
      { error: "return_spreadsheet_export_mark_unavailable",
        detail: "Marca de baixas já exportadas indisponível — geração bloqueada para não duplicar baixa no Omie. Tente de novo; persistindo, confira a migration do lote 1." },
      { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  let items: ReturnDecisionItem[];
  try {
    items = await loadItems(admin, organizationId, exportedKeys);
  } catch (error) {
    return NextResponse.json(
      { error: "return_spreadsheet_load_failed",
        detail: error instanceof Error ? error.message.slice(0, 200) : "erro desconhecido" },
      { status: 502, headers: { "Cache-Control": "no-store" } });
  }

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
    if (tplError) {
      // Fail-closed também sem escolha manual: erro ao ler o modelo ativo
      // não cai em silêncio para o Omie embutido — exportar no formato
      // errado é pior que não exportar. Sem modelo ativo (tpl null, sem
      // erro) o Omie embutido continua sendo o padrão legítimo.
      return NextResponse.json(
        { error: "export_template_unavailable",
          detail: "Modelo de exportação da empresa indisponível — geração bloqueada para não exportar no formato errado. Tente de novo; persistindo, confira em Modelos de exportação." },
        { status: 503, headers: { "Cache-Control": "no-store" } });
    }
    if (templateId && !tpl) {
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

  // Lote candidato à regeração: linhas válidas deste lado incluindo as
  // já exportadas. O escopo confirmado precisa bater exatamente com ele
  // (decisionKeys + fingerprint com o modelo atual); lote que mudou
  // desde a confirmação — baixa nova, modelo trocado — exige confirmar
  // de novo sobre o lote atual, nunca libera o lote novo de carona.
  const candidateRows = classifyReturnItems(items, { includeAlreadyExported: true })
    .valid.filter((item) => item.side === side);
  const candidateKeys = candidateRows.map((row) => row.decisionKey).sort();
  const candidateFingerprint = exportFingerprint(side, templateKey, candidateKeys);
  const regenerateScope = {
    decisionKeys: candidateKeys,
    fingerprint: candidateFingerprint,
  };
  const scopedRegenerate = confirmRegenerate
    && regenerateDecisionKeys !== null
    && regenerateFingerprint === candidateFingerprint
    && regenerateDecisionKeys.length === candidateKeys.length
    && regenerateDecisionKeys.every((key, index) => key === candidateKeys[index]);
  const classifyOptions = scopedRegenerate
    ? { includeAlreadyExportedKeys: new Set(candidateKeys) }
    : {};
  const preview = buildReturnPreview(items, classifyOptions);
  const classifiedAll = classifyReturnItems(items, classifyOptions);
  const sideRows = classifiedAll.valid.filter((item) => item.side === side);

  // Trava de reimportação: mesmo lote + mesmo modelo já gerado antes.
  const fingerprint = exportFingerprint(
    side, templateKey, sideRows.map((row) => row.decisionKey));
  const { data: priorGeneration, error: priorError } = await admin
    .from("organization_export_generations")
    .select("id, rows, created_at")
    .eq("organization_id", organizationId).eq("fingerprint", fingerprint)
    .maybeSingle();
  if (priorError) {
    return NextResponse.json(
      { error: "return_spreadsheet_generation_registry_unavailable",
        detail: "Registro de gerações indisponível — geração bloqueada para não duplicar baixa no Omie." },
      { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  const alreadyGenerated = priorGeneration
    ? { rows: Number(priorGeneration.rows), at: String(priorGeneration.created_at) }
    : null;

  if (mode === "preview") {
    return NextResponse.json(
      { ok: true, preview, templateKey, alreadyGenerated, regenerateScope },
      { status: 200, headers: { "Cache-Control": "no-store" } });
  }
  if (alreadyGenerated && !scopedRegenerate) {
    return NextResponse.json(
      { error: "export_already_generated",
        detail: `Este lote já foi gerado neste modelo (${alreadyGenerated.rows} linha(s) em ${alreadyGenerated.at.slice(0, 10)}). Importar de novo no ERP duplica — confirme explicitamente para gerar outra vez.`,
        preview, alreadyGenerated, regenerateScope },
      { status: 409, headers: { "Cache-Control": "no-store" } });
  }

  const rows = sideRows;
  const excludedExported = classifiedAll.excludedAlreadyExported
    .filter((item) => item.side === side).length;
  if (confirmRegenerate && !scopedRegenerate
      && candidateRows.some((row) => row.alreadyExported)) {
    // Confirmação sem escopo ou de lote já mudado: nada sai. O 409 leva
    // o escopo atual para o operador confirmar sobre o lote de agora.
    return NextResponse.json(
      { error: "export_already_generated",
        detail: "A confirmação de regeração não corresponde ao lote atual (sem escopo ou lote/modelo mudou desde a confirmação) — nada foi gerado. Confira a prévia e confirme de novo sobre o lote atual.",
        preview, regenerateScope },
      { status: 409, headers: { "Cache-Control": "no-store" } });
  }
  if (!rows.length && excludedExported > 0 && !scopedRegenerate) {
    return NextResponse.json(
      { error: "export_already_generated",
        detail: `${excludedExported} baixa(s) deste lado já foram exportadas em geração anterior e ficaram fora desta planilha. Importar de novo no ERP duplica — confirme explicitamente para regerar incluindo as já exportadas.`,
        preview, regenerateScope },
      { status: 409, headers: { "Cache-Control": "no-store" } });
  }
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

  // Registra a geração e reivindica cada decisão numa transação só,
  // ANTES de entregar o arquivo. Falha aqui = arquivo não sai
  // (fail-closed): sem marca, a próxima geração reemitiria estas baixas.
  const { error: claimError } = await admin.rpc("claim_omie_return_generation", {
    p_actor_id: guard.ctx.userId,
    p_organization_id: organizationId,
    p_side: side,
    p_template_key: templateKey,
    p_fingerprint: fingerprint,
    p_decision_keys: rows.map((row) => row.decisionKey),
    // Só o escopo validado libera regerar — e só para estas chaves,
    // que são exatamente as do lote confirmado.
    p_allow_regenerate: scopedRegenerate,
  });
  if (claimError) {
    const conflict = claimError.code === "23505";
    return NextResponse.json(
      { error: conflict ? "export_already_generated" : "return_spreadsheet_generation_registry_unavailable",
        detail: conflict
          ? "Alguma baixa deste lote já foi exportada em outra geração (ou foi exportada, estornada e re-baixada: mesmo fato, chave nova) — nada foi gerado. Atualize a prévia: já exportadas ficam fora; reemitir exige confirmação explícita de regerar, e importar de novo no Omie duplica se a primeira já entrou."
          : "Não foi possível registrar a geração — arquivo não entregue para não duplicar baixa no Omie. Tente de novo.",
        preview },
      { status: conflict ? 409 : 503, headers: { "Cache-Control": "no-store" } });
  }

  await recordAuditEvent({
    organizationId,
    actorId: guard.ctx.userId,
    actorEmail: guard.ctx.userEmail,
    eventType: "omie.return_spreadsheet_generated",
    entityType: "settlement_batch",
    entityId: `return-${side}-${new Date().toISOString().slice(0, 10)}`,
    metadata: {
      side, templateKey, fingerprint,
      regenerateScoped: scopedRegenerate,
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
