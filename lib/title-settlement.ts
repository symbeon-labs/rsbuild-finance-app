import type { FinancialRecord } from "./finance";
import type { ReceivableTitle, ReconciliationMatch } from "./reconciliation";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value.trim());
}

/**
 * Filtra apenas títulos em aberto/parciais com correspondência bancária pronta
 * para baixa, excluindo títulos já liquidados no ERP.
 */
export function getReadyToSettleMatches(matches: ReconciliationMatch[]): ReconciliationMatch[] {
  return matches.filter(
    (m) =>
      m.suggestedStatus === "pronto_para_baixa" &&
      m.title.status !== "baixado" &&
      m.title.status !== "cancelado"
  );
}

/**
 * Determina se a baixa pode usar o RPC transacional de alocação título-extrato
 * (`confirm_bank_title_allocation`), exigindo UUIDs reais, movimento pendente
 * e valor do movimento dentro do saldo em aberto do título.
 */
export function canUseTransactionalBankAllocation(
  title: ReceivableTitle,
  record?: FinancialRecord | null
): record is FinancialRecord {
  if (!record || !isUuid(title.id) || !isUuid(record.id)) return false;
  if (title.status === "baixado" || title.status === "cancelado") return false;
  if (record.status !== "pendente") return false;
  const openMinor = Math.round((title.balance ?? title.amount) * 100);
  const moveMinor = Math.round(Math.abs(record.amount) * 100);
  return openMinor > 0 && moveMinor > 0 && moveMinor <= openMinor;
}

export function buildBankAllocationRequest(title: ReceivableTitle, record: FinancialRecord) {
  const openAmount = title.balance ?? title.amount;
  const isExact = Math.abs(Math.abs(record.amount) - openAmount) < 0.01;
  return {
    titleId: title.id,
    direction: title.category === "payable" ? ("payable" as const) : ("receivable" as const),
    movementIds: [record.id],
    status: isExact ? ("exact" as const) : ("partial" as const),
    idempotencyKey: `ui-settle:${title.id}:${record.id}`,
    observation: `Baixa conciliada via Mesa de Conciliação · ${title.documentNumber || "S/N"}`
  };
}

export function buildFallbackSettlementRequest(
  title: ReceivableTitle,
  record?: FinancialRecord | null,
  fallbackDate?: string
) {
  const direction = title.category === "payable" ? ("payable" as const) : ("receivable" as const);
  const amount = record ? Math.abs(record.amount) : (title.balance ?? title.amount);
  const settlementDate = record?.date || fallbackDate || new Date().toISOString().slice(0, 10);
  return {
    titleId: isUuid(title.id) ? title.id : undefined,
    direction,
    receivableTitleId: direction === "receivable" && isUuid(title.id) ? title.id : undefined,
    documentNumber: title.documentNumber?.trim() || "S/N",
    customerName: title.customerName?.trim() || "Contraparte",
    amount,
    settlementDate,
    sourceRecordId: record?.sourceRecordId || record?.id,
    observation: record
      ? `Baixa conciliada via RSBUILD Finance · Movimento ${record.sourceRecordId || record.id}`
      : "Baixa manual registrada no RSBUILD Finance"
  };
}
