import type { FinancialRecord } from "./finance";
import type { ReceivableTitle, ReconciliationMatch } from "./reconciliation";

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

export function toMinor(amount: number): number {
  return Math.round(Math.abs(amount) * 100);
}

/** Saldo em aberto do título, em centavos. */
export function titleBalanceMinor(title: ReceivableTitle): number {
  return toMinor(title.balance ?? title.amount);
}

/**
 * Lê o valor editado pelo operador ("1.234,56", "1234.56", "1234,5").
 * Retorna centavos ou null quando o texto não é um valor válido.
 */
export function parseSettlementAmountInput(text: string): number | null {
  const cleaned = text.trim().replace(/^R\$\s*/i, "").replace(/\s/g, "");
  if (!cleaned) return null;
  let normalized: string;
  if (cleaned.includes(",")) {
    // pt-BR: ponto é milhar, vírgula é decimal.
    normalized = cleaned.replace(/\./g, "").replace(",", ".");
  } else {
    normalized = cleaned;
  }
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 100);
}

/** Centavos → texto editável pt-BR sem separador de milhar ("1234,56"). */
export function formatMinorInput(minor: number): string {
  return (minor / 100).toFixed(2).replace(".", ",");
}

export type SettlementAmountEvaluation = {
  ok: boolean;
  /** Exceção = baixa que não fecha título e movimento por inteiro: exige justificativa manual. */
  exception: boolean;
  maxMinor: number;
  remainingTitleMinor: number;
  remainingMovementMinor: number;
  error?: string;
};

/**
 * Valor editável da baixa: maior que zero e dentro do saldo do título e do
 * valor do movimento. Exato (sem justificativa manual, memória automática)
 * só quando o valor fecha saldo e movimento ao mesmo tempo; qualquer
 * parcial — editado ou natural — é exceção e pede justificativa.
 */
export function evaluateSettlementAmount(input: {
  amountMinor: number | null;
  balanceMinor: number;
  movementMinor: number;
}): SettlementAmountEvaluation {
  const maxMinor = Math.min(input.balanceMinor, input.movementMinor);
  const amountMinor = input.amountMinor ?? 0;
  const base = {
    maxMinor,
    remainingTitleMinor: Math.max(0, input.balanceMinor - amountMinor),
    remainingMovementMinor: Math.max(0, input.movementMinor - amountMinor),
    exception: amountMinor !== input.balanceMinor || amountMinor !== input.movementMinor
  };
  if (!input.amountMinor || !Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
    return { ...base, ok: false, error: "Informe um valor de baixa maior que zero." };
  }
  if (input.amountMinor > input.balanceMinor) {
    return { ...base, ok: false, error: "Valor acima do saldo em aberto do título." };
  }
  if (input.amountMinor > input.movementMinor) {
    return { ...base, ok: false, error: "Valor acima do movimento bancário vinculado." };
  }
  return { ...base, ok: true };
}

export function buildBankAllocationRequest(
  title: ReceivableTitle,
  record: FinancialRecord,
  options: { amountMinor?: number; justification?: string } = {}
) {
  const balanceMinor = titleBalanceMinor(title);
  const movementMinor = toMinor(record.amount);
  const amountMinor = options.amountMinor ?? movementMinor;
  const edited = amountMinor !== movementMinor;
  return {
    titleId: title.id,
    direction: title.category === "payable" ? ("payable" as const) : ("receivable" as const),
    movementIds: [record.id],
    status: amountMinor === balanceMinor ? ("exact" as const) : ("partial" as const),
    // Valor integral mantém a chave histórica (idempotência contínua);
    // valor editado ganha chave própria para não colidir com a integral.
    idempotencyKey: edited
      ? `ui-settle:${title.id}:${record.id}:${amountMinor}`
      : `ui-settle:${title.id}:${record.id}`,
    observation: `Baixa conciliada via Mesa de Conciliação · ${title.documentNumber || "S/N"}`,
    // Só viaja quando editado: sem ele, o servidor aloca o disponível do
    // movimento (comportamento anterior à migration do valor editável).
    ...(edited ? { amountMinor } : {}),
    ...(options.justification ? { justification: options.justification } : {})
  };
}
