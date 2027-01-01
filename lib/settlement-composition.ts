/**
 * Composição da baixa: recebido = principal + juros + multa − desconto.
 *
 * Boleto pago atrasado entra no banco pelo total (principal + juros), mas o
 * título Omie guarda o principal. Sem decompor, a diferença vira "valor
 * divergente" genérico. Aqui cada componente é nomeado com a fonte:
 * - juros/multa/desconto registrados na Omie (baixa já feita lá) explicam a
 *   diferença e o casamento é exato com juros;
 * - título ainda aberto pago atrasado: a Omie não gerou juros (não houve
 *   baixa lá), então a diferença é juros PRESUMIDO — nunca rotulado "da Omie";
 * - divergência de verdade é só o resto não explicado.
 */

export type SettlementComponents = {
  principal: number;
  interest: number;
  fine: number;
  discount: number;
};

const cents = (value: number) => Math.round((Number.isFinite(value) ? value : 0) * 100);

/** Total da composição em centavos — comparação sempre ao centavo. */
export function compositionTotalMinor(c: SettlementComponents): number {
  return cents(c.principal) + cents(c.interest) + cents(c.fine) - cents(c.discount);
}

export function hasSettlementComponents(c: Partial<SettlementComponents>): boolean {
  return cents(c.interest ?? 0) > 0 || cents(c.fine ?? 0) > 0 || cents(c.discount ?? 0) > 0;
}

export type CompositionCheck = {
  /** principal + juros + multa − desconto, em R$. */
  total: number;
  /** recebido − total: 0 fecha; ≠0 é o resto não explicado. */
  unexplained: number;
  closes: boolean;
};

/**
 * Confere a composição contra o valor recebido/pago registrado.
 * Gate anti-dupla-contagem: se o valor pago já é o total recebido, ele fecha
 * com a composição uma única vez — nunca somar juros sobre ele de novo.
 */
export function checkComposition(c: SettlementComponents, received: number): CompositionCheck {
  const totalMinor = compositionTotalMinor(c);
  const unexplainedMinor = cents(received) - totalMinor;
  return {
    total: totalMinor / 100,
    unexplained: unexplainedMinor / 100,
    closes: unexplainedMinor === 0,
  };
}

export type InterestExplanation =
  | { kind: "omie"; interest: number; fine: number; discount: number; total: number }
  | { kind: "presumed"; interest: number; total: number }
  | { kind: "none" };

/**
 * Explica a diferença banco × título.
 * - Título liquidado com componentes da Omie e banco = composição: "omie".
 * - Título aberto e banco > principal: diferença é juros presumido.
 * - Banco menor (desconto/tarifa/parcial) nunca vira juros inventado.
 */
export function explainInterest(input: {
  bankAmount: number;
  principal: number;
  settled: boolean;
  interest?: number;
  fine?: number;
  discount?: number;
  /** Juros presumido só existe pago depois do vencimento. */
  dueDate?: string;
  recordDate?: string;
}): InterestExplanation {
  const bank = Math.abs(input.bankAmount);
  const components: SettlementComponents = {
    principal: input.principal,
    interest: input.interest ?? 0,
    fine: input.fine ?? 0,
    discount: input.discount ?? 0,
  };
  if (input.settled && hasSettlementComponents(components)) {
    const check = checkComposition(components, bank);
    if (check.closes) {
      return {
        kind: "omie",
        interest: components.interest,
        fine: components.fine,
        discount: components.discount,
        total: check.total,
      };
    }
    return { kind: "none" };
  }
  if (!input.settled && cents(bank) > cents(input.principal)
    && !(input.dueDate && input.recordDate && input.recordDate <= input.dueDate)) {
    const interestMinor = cents(bank) - cents(input.principal);
    // Plausibilidade: multa típica 2% + juros ~1%/mês. Acima de 20% do
    // principal a diferença é divergência/agrupado, não juros presumido.
    if (interestMinor > Math.round(cents(input.principal) * 0.2)) {
      return { kind: "none" };
    }
    return { kind: "presumed", interest: interestMinor / 100, total: bank };
  }
  return { kind: "none" };
}

const brl = (value: number) => `R$ ${value.toFixed(2).replace(".", ",")}`;

/** Linha legível da composição: "principal R$ A + juros R$ B = R$ C (juros Omie)". */
export function compositionLabel(input: {
  principal: number;
  interest?: number;
  fine?: number;
  discount?: number;
  source: "omie" | "presumed";
}): string {
  const parts = [`principal ${brl(input.principal)}`];
  if ((input.interest ?? 0) > 0) parts.push(`juros ${brl(input.interest ?? 0)}`);
  if ((input.fine ?? 0) > 0) parts.push(`multa ${brl(input.fine ?? 0)}`);
  if ((input.discount ?? 0) > 0) parts.push(`− desconto ${brl(input.discount ?? 0)}`);
  const total = compositionTotalMinor({
    principal: input.principal,
    interest: input.interest ?? 0,
    fine: input.fine ?? 0,
    discount: input.discount ?? 0,
  }) / 100;
  const source = input.source === "omie" ? "juros Omie" : "juros presumido — confirmar";
  return `${parts.join(" + ")} = ${brl(total)} (${source})`;
}

/** Juros do candidato para o filtro "Com juros": Omie ou presumido. */
export function candidateInterest(input: {
  bankAmount: number;
  principal: number;
  settled: boolean;
  interest?: number;
  fine?: number;
  discount?: number;
  dueDate?: string;
  recordDate?: string;
}): { interest: number; source: "omie" | "presumed" } | null {
  const explanation = explainInterest(input);
  if (explanation.kind === "none" || explanation.interest <= 0) return null;
  return { interest: explanation.interest, source: explanation.kind };
}
