import type { FinancialRecord } from "./finance";
import type { ReceivableTitle, ReconciliationMatch } from "./reconciliation";
import { accountCompatibility, isEligibleForTitleMatch, isExactAmount, isPendingMovement } from "./reconciliation-rule";
import { titleComparisonAmount } from "./match-memory";
import { explainInterest } from "./settlement-composition";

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
  // Mesma disposição da fachada (lote 4), defesa em profundidade:
  // pronto exige movimento pendente elegível vinculado, valor exato
  // contra o saldo comparável, conta não divergente e unicidade
  // título↔movimento. Liquidado/cancelado/agregado nunca prontos.
  const seenTitles = new Set<string>();
  const seenRecords = new Set<string>();
  return matches.filter((m) => {
    if (m.suggestedStatus !== "pronto_para_baixa") return false;
    if (m.title.status === "baixado" || m.title.status === "cancelado") return false;
    const record = m.statementRecord;
    if (!record || !isPendingMovement(record)) return false;
    if (!isEligibleForTitleMatch(record.description)) return false;
    if (!isExactAmount(record.amount, titleComparisonAmount(m.title))) return false;
    if (accountCompatibility(m.title.bankAccount, record) === "divergente") return false;
    if (seenTitles.has(m.title.id) || seenRecords.has(record.id)) return false;
    seenTitles.add(m.title.id);
    seenRecords.add(record.id);
    return true;
  });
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
  if (openMinor <= 0 || moveMinor <= 0) return false;
  if (moveMinor <= openMinor) return true;
  // Boleto pago atrasado: movimento = saldo + juros presumido. Só com
  // vencimento anterior ao movimento — diferença sem atraso é divergência.
  return title.dueDate < record.date
    && explainInterest({
      bankAmount: record.amount, principal: title.balance ?? title.amount,
      settled: false,
    }).kind === "presumed";
}

export function buildBankAllocationRequest(title: ReceivableTitle, record: FinancialRecord) {
  const openAmount = title.balance ?? title.amount;
  const isExact = isExactAmount(record.amount, openAmount);
  const explanation = !isExact && title.dueDate < record.date
    ? explainInterest({ bankAmount: record.amount, principal: openAmount, settled: false })
    : { kind: "none" as const };
  const presumedInterestMinor = explanation.kind === "presumed"
    ? Math.round(explanation.interest * 100)
    : 0;
  return {
    titleId: title.id,
    direction: title.category === "payable" ? ("payable" as const) : ("receivable" as const),
    movementIds: [record.id],
    // Composição que fecha (saldo + juros presumido) é exata: alçada de
    // divergente só quando sobra resto não explicado.
    status: isExact || presumedInterestMinor > 0 ? ("exact" as const) : ("partial" as const),
    idempotencyKey: `ui-settle:${title.id}:${record.id}`,
    observation: `Baixa conciliada via Mesa de Conciliação · ${title.documentNumber || "S/N"}`,
    interestMinor: presumedInterestMinor,
    fineMinor: 0,
    discountMinor: 0,
  };
}
