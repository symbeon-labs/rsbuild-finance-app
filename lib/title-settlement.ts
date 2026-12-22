import type { FinancialRecord } from "./finance";
import type { ReceivableTitle, ReconciliationMatch } from "./reconciliation";
import { isEligibleForTitleMatch, isExactAmount } from "./reconciliation-rule";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value.trim());
}

/** Bank-linked allocations are permitted for the operational role as well as executives. */
export function canConfirmBankLinkedSettlement(role?: string | null): boolean {
  return role === "owner" || role === "admin" || role === "operator";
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
      m.title.status !== "cancelado" &&
      // P0 defesa em profundidade: agregado nunca está pronto para baixar.
      (!m.statementRecord || isEligibleForTitleMatch(m.statementRecord.description))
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
  if (!isEligibleForTitleMatch(record.description)) return false;
  const openMinor = Math.round((title.balance ?? title.amount) * 100);
  const moveMinor = Math.round(Math.abs(record.amount) * 100);
  return openMinor > 0 && moveMinor > 0 && moveMinor <= openMinor;
}

export function buildBankAllocationRequest(title: ReceivableTitle, record: FinancialRecord) {
  const openAmount = title.balance ?? title.amount;
  const isExact = isExactAmount(record.amount, openAmount);
  return {
    titleId: title.id,
    direction: title.category === "payable" ? ("payable" as const) : ("receivable" as const),
    movementIds: [record.id],
    status: isExact ? ("exact" as const) : ("partial" as const),
    idempotencyKey: `ui-settle:${title.id}:${record.id}`,
    observation: `Baixa conciliada via Mesa de Conciliação · ${title.documentNumber || "S/N"}`
  };
}
