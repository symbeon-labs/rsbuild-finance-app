import { accountCompatibility, counterpartySignal, isEligibleForTitleMatch, RECONCILIATION_RULE } from "./reconciliation-rule";

export type BankDirection = "entrada" | "saída";
export type BankMovement = {
  id: string; transactionDate: string; description: string;
  amountMinor: number; direction: BankDirection; sourceRecordId: string | null;
  availableMinor: number;
  /** Banco do extrato, quando identificado (trava de conta da fachada). */
  bankCode?: string | null; bankName?: string | null; accountLabel?: string | null;
};
export type FinancialTitle = {
  id: string; direction: "receivable" | "payable"; counterparty: string;
  /** Razão social: a similaridade usa o melhor sinal entre os dois nomes. */
  counterpartyLegalName?: string | null;
  documentNumber: string | null; dueDate: string; amountMinor: number;
  remainingMinor: number;
  ourNumber?: string | null; counterpartyDoc?: string | null;
  /** Conta prevista no título (texto Omie), quando real. */
  bankAccount?: string | null;
};
export type BankTitleSuggestion = {
  titleId: string; direction: "receivable" | "payable";
  status: "exact" | "probable" | "partial" | "grouped" | "ambiguous";
  confidence: number; movementIds: string[]; matchedMinor: number;
  remainingAfterMinor: number; reasons: string[];
};

function normalize(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR").replace(/[^a-z0-9]+/g, " ").trim();
}
function tokens(value: string): Set<string> {
  return new Set(normalize(value).split(/\s+/).filter(t => t.length >= 3));
}
function similarity(a: string, b: string): number {
  const left = tokens(a), right = tokens(b);
  if (!left.size || !right.size) return 0;
  const overlap = [...left].filter(t => right.has(t)).length;
  return overlap / Math.max(left.size, right.size);
}
function daysBetween(a: string, b: string): number {
  const left = Date.parse(a + "T00:00:00Z"), right = Date.parse(b + "T00:00:00Z");
  return Math.round(Math.abs(left - right) / 86_400_000);
}
function expectedDirection(title: FinancialTitle): BankDirection {
  return title.direction === "payable" ? "saída" : "entrada";
}
function scoreMovement(title: FinancialTitle, movement: BankMovement): number {
  if (movement.direction !== expectedDirection(title) || movement.availableMinor <= 0) return 0;
  const days = daysBetween(title.dueDate, movement.transactionDate);
  if (days > RECONCILIATION_RULE.windowDays) return 0;
  const nameScore = Math.max(
    similarity(title.counterparty, movement.description),
    title.counterpartyLegalName ? similarity(title.counterpartyLegalName, movement.description) : 0
  );
  if (nameScore < 0.18) return 0;
  const amountRatio = Math.min(movement.availableMinor, title.remainingMinor) /
    Math.max(movement.availableMinor, title.remainingMinor);
  const dateScore = Math.max(0, 1 - days / 15);
  return nameScore * 0.55 + amountRatio * 0.30 + dateScore * 0.15;
}

export function suggestBankTitleMatches(
  titles: FinancialTitle[], movements: BankMovement[],
  options: { allowValueDateProbable?: boolean } = {}
): BankTitleSuggestion[] {
  // P0: agregado (resumo SafraPay, tarifa, lote...) nunca vira sugestão
  // título a título — trilha própria. Vale também para o provável opt-in.
  const available = new Map(movements.filter(m => m.availableMinor > 0 && isEligibleForTitleMatch(m.description)).map(m => [m.id, m]));
  const suggestions: BankTitleSuggestion[] = [];
  const orderedTitles = [...titles].filter(t => t.remainingMinor > 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  for (const title of orderedTitles) {
    const ranked = [...available.values()]
      .map(movement => ({ movement, score: scoreMovement(title, movement) }))
      .filter(item => item.score >= 0.24)
      .sort((a, b) => b.score - a.score);
    if (!ranked.length) continue;

    // Exato = mesma definição da mesa (lote 4): valor integral, janela da
    // fachada, sinal de contraparte da fachada e conta não divergente.
    // Similaridade sozinha ranqueia revisão, não cria pronto.
    const exact = ranked.filter(item => item.movement.availableMinor === title.remainingMinor &&
      daysBetween(title.dueDate, item.movement.transactionDate) <= RECONCILIATION_RULE.windowDays &&
      counterpartySignal(item.movement.description, {
        documentNumber: title.documentNumber, ourNumber: title.ourNumber,
        names: [title.counterparty, title.counterpartyLegalName],
        counterpartyDoc: title.counterpartyDoc,
      }) !== null &&
      accountCompatibility(title.bankAccount, item.movement) !== "divergente");
    if (exact.length === 1) {
      const item = exact[0];
      suggestions.push({ titleId: title.id, direction: title.direction, status: "exact",
        confidence: Math.min(0.99, item.score), movementIds: [item.movement.id],
        matchedMinor: title.remainingMinor, remainingAfterMinor: 0,
        reasons: ["Valor integral disponível", "Contraparte compatível", `Data dentro de ${RECONCILIATION_RULE.windowDays} dias`] });
      available.delete(item.movement.id);
      continue;
    }
    if (exact.length > 1) {
      suggestions.push({ titleId: title.id, direction: title.direction, status: "ambiguous",
        confidence: 0.4, movementIds: exact.map(x => x.movement.id),
        matchedMinor: title.remainingMinor, remainingAfterMinor: 0,
        reasons: ["Mais de uma movimentação atende aos critérios; exige escolha manual"] });
      continue;
    }

    const grouped: typeof ranked = [];
    let sum = 0;
    for (const item of ranked) {
      if (grouped.length === 3) break;
      if (item.score < 0.30 || daysBetween(title.dueDate, item.movement.transactionDate) > RECONCILIATION_RULE.groupedWindowDays) continue;
      if (sum + item.movement.availableMinor > title.remainingMinor) continue;
      grouped.push(item); sum += item.movement.availableMinor;
      if (sum === title.remainingMinor) break;
    }
    if (grouped.length >= 2 && sum === title.remainingMinor) {
      suggestions.push({ titleId: title.id, direction: title.direction, status: "grouped",
        confidence: Math.min(0.94, grouped.reduce((v, x) => v + x.score, 0) / grouped.length),
        movementIds: grouped.map(x => x.movement.id), matchedMinor: sum, remainingAfterMinor: 0,
        reasons: ["Soma de movimentações cobre o saldo exato", "Cada movimentação será reservada para uma única sugestão"] });
      grouped.forEach(x => available.delete(x.movement.id));
      continue;
    }

    const partial = ranked.find(item => item.movement.availableMinor < title.remainingMinor &&
      item.score >= 0.34 && daysBetween(title.dueDate, item.movement.transactionDate) <= RECONCILIATION_RULE.windowDays);
    if (partial) {
      suggestions.push({ titleId: title.id, direction: title.direction, status: "partial",
        confidence: Math.min(0.88, partial.score), movementIds: [partial.movement.id],
        matchedMinor: partial.movement.availableMinor,
        remainingAfterMinor: title.remainingMinor - partial.movement.availableMinor,
        reasons: ["Movimentação cobre apenas parte do saldo", "A confirmação deve preservar o saldo remanescente"] });
      available.delete(partial.movement.id);
    } else if (ranked[0].score < 0.45 ||
      (ranked[0].movement.availableMinor === title.remainingMinor &&
        accountCompatibility(title.bankAccount, ranked[0].movement) === "divergente")) {
      const accountDivergent = accountCompatibility(title.bankAccount, ranked[0].movement) === "divergente";
      suggestions.push({ titleId: title.id, direction: title.direction, status: "probable",
        confidence: ranked[0].score, movementIds: [ranked[0].movement.id],
        matchedMinor: Math.min(title.remainingMinor, ranked[0].movement.availableMinor),
        remainingAfterMinor: Math.max(0, title.remainingMinor - ranked[0].movement.availableMinor),
        reasons: [accountDivergent
          ? `Conta divergente: título prevê ${title.bankAccount}, movimento em outra conta — revisar`
          : "Correspondência aproximada por contraparte, valor e data; requer conferência"] });
      // Unicidade na disposição: provável também reserva o movimento —
      // o mesmo movimento não é sugerido para dois títulos.
      available.delete(ranked[0].movement.id);
    }
  }
  if (options.allowValueDateProbable) {
    // Extratos reais trazem descrições genéricas (cartão, tarifa, DDA) sem
    // contraparte nem documento. Quando valor exato + direção + janela de
    // 14 dias apontam para um único movimento e um único título, a sugestão
    // é provável e exige revisão humana; nunca baixa automática.
    const suggestedTitleIds = new Set(suggestions.map(s => s.titleId));
    for (const title of orderedTitles) {
      if (suggestedTitleIds.has(title.id)) continue;
      const candidates = [...available.values()].filter(m =>
        m.direction === expectedDirection(title) &&
        m.availableMinor === title.remainingMinor &&
        daysBetween(title.dueDate, m.transactionDate) <= RECONCILIATION_RULE.windowDays);
      if (candidates.length !== 1) continue;
      const movement = candidates[0];
      const competingTitles = orderedTitles.filter(other =>
        other.id !== title.id && !suggestedTitleIds.has(other.id) &&
        expectedDirection(other) === movement.direction &&
        other.remainingMinor === movement.availableMinor &&
        daysBetween(other.dueDate, movement.transactionDate) <= RECONCILIATION_RULE.windowDays);
      if (competingTitles.length) continue;
      suggestions.push({ titleId: title.id, direction: title.direction, status: "probable",
        confidence: 0.45, movementIds: [movement.id],
        matchedMinor: title.remainingMinor, remainingAfterMinor: 0,
        reasons: [`Valor exato e data dentro de ${RECONCILIATION_RULE.windowDays} dias`, "Descrição do extrato sem contraparte identificável; requer conferência"] });
      available.delete(movement.id);
      suggestedTitleIds.add(title.id);
    }
  }
  return suggestions.sort((a, b) => b.confidence - a.confidence);
}
