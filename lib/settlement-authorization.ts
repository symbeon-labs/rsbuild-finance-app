/**
 * Alçada da baixa título↔extrato derivada no servidor (P0 A1).
 *
 * O cliente não declara a natureza da baixa: `body.status` não autoriza
 * nada. Quem decide se a confirmação exige Owner/Admin é a equação da
 * RPC `confirm_bank_title_allocation` aplicada sobre dados lidos do
 * banco (saldo e vencimento do título, valor disponível dos movimentos):
 *
 *   totalMovimentos = saldo + juros + multa − desconto
 *
 * - Equação não fecha (parcial ou divergente, com ou sem componentes)
 *   → Owner/Admin, independente do status que o cliente declarar.
 * - Desconto ou multa, qualquer valor → Owner/Admin.
 * - Juros acima do presumido de boleto vencido → Owner/Admin. O
 *   presumido só existe com movimento posterior ao vencimento e é
 *   limitado a 20% do saldo (mesma plausibilidade de
 *   `explainInterest` em settlement-composition.ts); sem atraso o
 *   teto é zero, então qualquer juros exige executivo.
 * - Exata, ou exata com juros presumido dentro do teto → operador pode.
 *
 * Saldo ≤ 0 não exige executivo aqui: nenhuma baixa nova nasce de
 * título fechado — a RPC só devolve o replay idempotente ou recusa
 * `title_not_open`. Barrar o operador nesse ponto quebraria o retry
 * idempotente de uma baixa exata já confirmada por ele.
 */

export type SettlementAuthorizationReason =
  | "discount"
  | "fine"
  | "interest_above_presumed"
  | "partial_or_divergent";

export type SettlementAuthorizationInput = {
  role: string;
  /** Saldo em aberto do título, em centavos (balance_minor da RPC). */
  balanceMinor: number;
  /** Vencimento do título (YYYY-MM-DD) ou null. */
  dueDate: string | null;
  /**
   * Soma do valor disponível dos movimentos (amount_minor − já alocado
   * na tabela da direção), espelhando o v_total da RPC.
   */
  movementTotalMinor: number;
  /** Data do movimento mais recente (YYYY-MM-DD) ou null. */
  latestMovementDate: string | null;
  interestMinor: number;
  fineMinor: number;
  discountMinor: number;
};

export type SettlementAuthorization = {
  /** true quando a baixa só pode ser confirmada por Owner/Admin. */
  executiveRequired: boolean;
  /** true quando o papel informado pode confirmar. */
  allowed: boolean;
  reasons: SettlementAuthorizationReason[];
  /** Teto de juros presumido aplicado, em centavos. */
  presumedInterestCapMinor: number;
};

const dateOnly = (value: string | null): string | null =>
  value && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;

/**
 * Teto do juros presumido: 20% do saldo, e só quando o movimento é
 * posterior ao vencimento (diferença sem atraso é divergência).
 */
export function presumedInterestCapMinor(
  balanceMinor: number,
  dueDate: string | null,
  latestMovementDate: string | null
): number {
  const due = dateOnly(dueDate);
  const movement = dateOnly(latestMovementDate);
  if (!due || !movement || movement <= due || balanceMinor <= 0) return 0;
  return Math.round(balanceMinor * 0.2);
}

export function authorizeBankSettlement(
  input: SettlementAuthorizationInput
): SettlementAuthorization {
  const cap = presumedInterestCapMinor(
    input.balanceMinor,
    input.dueDate,
    input.latestMovementDate
  );
  const reasons: SettlementAuthorizationReason[] = [];
  if (input.balanceMinor > 0) {
    if (input.discountMinor > 0) reasons.push("discount");
    if (input.fineMinor > 0) reasons.push("fine");
    if (input.interestMinor > cap) reasons.push("interest_above_presumed");
    // Equação da RPC: com componentes ela exige fechamento ao centavo;
    // sem componentes, total menor que o saldo é parcial e maior é
    // divergente. Nos dois casos, != é parcial/divergente.
    const expectedMinor =
      input.balanceMinor + input.interestMinor + input.fineMinor - input.discountMinor;
    if (input.movementTotalMinor !== expectedMinor) {
      reasons.push("partial_or_divergent");
    }
  }
  const executiveRequired = reasons.length > 0;
  const isExecutive = input.role === "owner" || input.role === "admin";
  return {
    executiveRequired,
    allowed: !executiveRequired || isExecutive,
    reasons,
    presumedInterestCapMinor: cap,
  };
}
