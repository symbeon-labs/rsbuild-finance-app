import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { recordAuditEvent } from "@/lib/api/audit";
import { createAdminClient } from "@/lib/supabase/admin";
import { readAllRows } from "@/lib/api/read-all";
import {
  MANUAL_SOURCE_SYSTEM,
  checkManualImportGate,
  manualSourceReference,
} from "@/lib/manual-import-gate";

export const dynamic = "force-dynamic";

const MAX_TITLES = 20000;

export async function GET(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin", "operator", "viewer"], ["finance", "reconciliation"]);
  if (!guard.ok) return guard.response;
  const { supabase } = guard.ctx;

  // Helper único de leitura paginada: teto de produto por lado com flag
  // truncado honesta (linha sentinela além do teto), sem corte de 1.000.
  const loadAll = async (build: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: any }>) => {
    try {
      const result = await readAllRows(build, { maxRows: MAX_TITLES });
      return { data: result.rows, error: null, truncated: result.truncated };
    } catch (error) {
      return { data: null, error: error as any, truncated: false };
    }
  };
  // counterparty_legal_name (razão social) pode ainda não existir se a
  // migration não foi aplicada: nesse caso relê sem a coluna — a mesa
  // segue com o nome fantasia, sem quebrar.
  const loadTitles = (legalName: boolean) => Promise.all([
    loadAll((from, to) => supabase.from("receivable_titles")
      .select(`id, document_number, customer_name, ${legalName ? "counterparty_legal_name, " : ""}customer_doc, amount_minor, due_date, issue_date, bank_account, category, our_number, status, paid_amount_minor, balance_minor, settlement_date, due_time, issue_time, settlement_time, settlement_interest_minor, settlement_fine_minor, settlement_discount_minor` as any)
      .eq("organization_id", organizationId).is("legacy_migrated_at", null).neq("category", "payable").order("due_date", { ascending: true }).order("id", { ascending: true }).range(from, to)),
    loadAll((from, to) => supabase.from("payable_titles")
      .select(`id, document_number, supplier_name, ${legalName ? "counterparty_legal_name, " : ""}supplier_document, amount_minor, due_date, issue_date, bank_account, category, status, paid_amount_minor, balance_minor, settlement_date, due_time, issue_time, settlement_time, settlement_interest_minor, settlement_fine_minor, settlement_discount_minor` as any)
      .eq("organization_id", organizationId).order("due_date", { ascending: true }).order("id", { ascending: true }).range(from, to))
  ]);
  let [{ data, error, truncated: receivableTruncated }, { data: payableData, error: payableError, truncated: payableTruncated }] = await loadTitles(true);
  if ((error && /counterparty_legal_name/.test(error.message ?? "")) ||
      (payableError && /counterparty_legal_name/.test(payableError.message ?? ""))) {
    [{ data, error, truncated: receivableTruncated }, { data: payableData, error: payableError, truncated: payableTruncated }] = await loadTitles(false);
  }

  if (error || payableError) {
    console.error(JSON.stringify({ event: "rsbuild_titles_read_failed", organizationId, code: error?.code ?? payableError?.code ?? "unknown" }));
    return NextResponse.json({ error: "titles_unavailable" }, { status: 502 });
  }

  const titles = (data ?? []).map((row: any) => ({
    id: row.id,
    documentNumber: row.document_number,
    customerName: row.customer_name,
    customerLegalName: row.counterparty_legal_name ?? undefined,
    customerDoc: row.customer_doc ?? undefined,
    amount: Number(row.amount_minor) / 100,
    dueDate: row.due_date,
    dueTime: row.due_time ?? undefined,
    issueDate: row.issue_date ?? undefined,
    issueTime: row.issue_time ?? undefined,
    bankAccount: row.bank_account ?? undefined,
    category: row.category ?? undefined,
    ourNumber: row.our_number ?? undefined,
    paidAmount: Number(row.paid_amount_minor ?? 0) / 100,
    interest: row.settlement_interest_minor == null ? undefined : Number(row.settlement_interest_minor) / 100,
    fine: row.settlement_fine_minor == null ? undefined : Number(row.settlement_fine_minor) / 100,
    discount: row.settlement_discount_minor == null ? undefined : Number(row.settlement_discount_minor) / 100,
    balance: row.balance_minor == null ? undefined : Number(row.balance_minor) / 100,
    settlementDate: row.settlement_date ?? undefined,
    settlementTime: row.settlement_time ?? undefined,
    status: row.status
  }));

  const payables = (payableData ?? []).map((row: any) => ({
    id: row.id,
    documentNumber: row.document_number,
    customerName: row.supplier_name,
    customerLegalName: row.counterparty_legal_name ?? undefined,
    customerDoc: row.supplier_document ?? undefined,
    amount: Number(row.amount_minor) / 100,
    dueDate: row.due_date,
    issueDate: row.issue_date ?? undefined,
    settlementDate: row.settlement_date ?? undefined,
    settlementTime: row.settlement_time ?? undefined,
    dueTime: row.due_time ?? undefined,
    issueTime: row.issue_time ?? undefined,
    bankAccount: row.bank_account ?? undefined,
    category: "payable",
    paidAmount: Number(row.paid_amount_minor ?? 0) / 100,
    interest: row.settlement_interest_minor == null ? undefined : Number(row.settlement_interest_minor) / 100,
    fine: row.settlement_fine_minor == null ? undefined : Number(row.settlement_fine_minor) / 100,
    discount: row.settlement_discount_minor == null ? undefined : Number(row.settlement_discount_minor) / 100,
    balance: row.balance_minor == null ? undefined : Number(row.balance_minor) / 100,
    status: row.status === "paid" ? "baixado" : row.status === "partially_paid" ? "parcial" : row.status === "cancelled" ? "cancelado" : "pendente"
  }));

  const allTitles = [...titles, ...payables].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  return NextResponse.json({ titles: allTitles, count: allTitles.length, truncated: receivableTruncated || payableTruncated }, {
    status: 200, headers: { "Cache-Control": "private, no-store" }
  });
}

type TitleInput = {
  documentNumber?: unknown; customerName?: unknown; customerDoc?: unknown;
  amount?: unknown; dueDate?: unknown; dueTime?: unknown; issueDate?: unknown; issueTime?: unknown; settlementTime?: unknown;
  bankAccount?: unknown; category?: unknown; ourNumber?: unknown;
};

export async function POST(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin", "operator"], ["finance", "reconciliation"]);
  if (!guard.ok) return guard.response;
  const { supabase, userId, userEmail } = guard.ctx;

  // Título só do Omie em workspace Omie: importação manual fechada aqui
  // (e no RPC/banco). Fora de workspace Omie é migração, com origem fixa
  // do servidor — sourceSystem do cliente é ignorado sempre.
  const gate = await checkManualImportGate(createAdminClient(), organizationId);
  if (gate.unavailable) {
    return NextResponse.json(
      { error: "organization_unavailable", detail: "Não foi possível confirmar o workspace. Nada foi importado." },
      { status: 503, headers: { "Cache-Control": "private, no-store" } }
    );
  }
  if (gate.omieWorkspace) {
    await recordAuditEvent({
      organizationId, actorId: userId, actorEmail: userEmail,
      eventType: "titles.manual_import_refused", entityType: "financial_title",
      metadata: { reason: "omie_workspace" }
    });
    return NextResponse.json(
      {
        error: "manual_title_import_closed_omie_workspace",
        detail: "Neste workspace os títulos vêm só da sincronização Omie (somente leitura). Importação manual de títulos está fechada; corrija no Omie e sincronize. Nada foi importado."
      },
      { status: 403, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  let body: { titles?: TitleInput[] };
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "invalid_json" }, { status: 400 }); }

  const inputs = Array.isArray(body?.titles) ? body.titles : null;
  if (!inputs || !inputs.length || inputs.length > MAX_TITLES) {
    return NextResponse.json({ error: "invalid_titles_payload" }, { status: 400 });
  }

  const rows = inputs.map((t) => {
    const amount = Number(t.amount);
    const paidAmount = Number((t as any).paidAmount ?? 0);
    const balance = (t as any).balance === undefined ? undefined : Number((t as any).balance);
    const dueDate = typeof t.dueDate === "string" ? t.dueDate : "";
    const documentNumber = typeof t.documentNumber === "string" ? t.documentNumber.trim() : "";
    const customerName = typeof t.customerName === "string" ? t.customerName.trim() : "";
    const category = typeof t.category === "string" ? t.category.trim() : "";
    const direction = (t as any).direction === "payable" || category.toLowerCase() === "payable" ? "payable" : "receivable";
    const issueDate = typeof t.issueDate === "string" && t.issueDate ? t.issueDate : null;
    const settlementDate = typeof (t as any).settlementDate === "string" ? (t as any).settlementDate : null;
    return {
      direction,
      documentNumber: documentNumber.slice(0, 100),
      customerName: customerName.slice(0, 200),
      customerDoc: typeof t.customerDoc === "string" ? t.customerDoc.slice(0, 30) : null,
      amount,
      paidAmount: Number.isFinite(paidAmount) ? paidAmount : 0,
      balance: balance !== undefined && Number.isFinite(balance) ? balance : undefined,
      dueDate,
      issueDate,
      settlementDate,
      dueTime: typeof (t as any).dueTime === "string" ? (t as any).dueTime : null,
      issueTime: typeof (t as any).issueTime === "string" ? (t as any).issueTime : null,
      settlementTime: typeof (t as any).settlementTime === "string" ? (t as any).settlementTime : null,
      bankAccount: typeof t.bankAccount === "string" ? t.bankAccount.slice(0, 120) : null,
      category: category.slice(0, 120) || null,
      ourNumber: typeof t.ourNumber === "string" ? t.ourNumber.slice(0, 80) : null,
      status: typeof (t as any).status === "string" ? (t as any).status : null,
      sourceSystem: MANUAL_SOURCE_SYSTEM,
      sourceReference: manualSourceReference((t as any).sourceReference),
      notes: typeof (t as any).notes === "string" ? (t as any).notes.slice(0, 1000) : null
    };
  });

  const invalid = rows.filter((r) =>
    !r.documentNumber || !r.customerName ||
    !Number.isFinite(r.amount) || r.amount <= 0 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(r.dueDate) ||
    (r.issueDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(r.issueDate)) ||
    (r.settlementDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(r.settlementDate)) ||
    [r.dueTime, r.issueTime, r.settlementTime].some((time) => time !== null && !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time)) ||
    !Number.isFinite(r.paidAmount) || r.paidAmount < 0 ||
    (r.balance !== undefined && (!Number.isFinite(r.balance) || r.balance < 0))
  );
  if (invalid.length) {
    return NextResponse.json({ error: "invalid_titles_payload", detail: `${invalid.length} título(s) com campos obrigatórios inválidos.` }, { status: 422 });
  }

  const { data, error } = await supabase.rpc("import_financial_titles", {
    p_organization_id: organizationId,
    p_titles: rows
  });

  if (error) {
    console.error(JSON.stringify({ event: "rsbuild_titles_import_failed", organizationId, code: error.code }));
    return NextResponse.json({ error: "titles_import_failed" }, { status: 502 });
  }

  const result = data as {
    receivedCount?: number;
    insertedReceivableCount?: number;
    insertedPayableCount?: number;
    skippedDuplicateCount?: number;
  };

  await recordAuditEvent({
    organizationId, actorId: userId, actorEmail: userEmail,
    eventType: "titles.imported", entityType: "financial_title",
    metadata: {
      sourceSystem: MANUAL_SOURCE_SYSTEM,
      receivedCount: result?.receivedCount ?? rows.length,
      insertedReceivableCount: result?.insertedReceivableCount ?? 0,
      insertedPayableCount: result?.insertedPayableCount ?? 0,
      skippedDuplicateCount: result?.skippedDuplicateCount ?? 0
    }
  });

  return NextResponse.json({
    insertedCount: (result?.insertedReceivableCount ?? 0) + (result?.insertedPayableCount ?? 0),
    insertedReceivableCount: result?.insertedReceivableCount ?? 0,
    insertedPayableCount: result?.insertedPayableCount ?? 0,
    skippedDuplicateCount: result?.skippedDuplicateCount ?? 0,
    receivedCount: result?.receivedCount ?? rows.length
  }, {
    status: 201, headers: { "Cache-Control": "private, no-store" }
  });
}
