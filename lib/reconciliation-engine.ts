import type { Direction, FinancialRecord } from "./finance";
import { accountCompatibility, counterpartySignal, isEligibleForTitleMatch, isPendingMovement, RECONCILIATION_RULE } from "./reconciliation-rule";

export type FinancialTitle = {
  id: string;
  documentNumber?: string;
  ourNumber?: string;
  counterpartyName: string;
  counterpartyLegalName?: string | null;
  counterpartyDoc?: string | null;
  bankAccount?: string | null;
  amount: number;
  dueDate: string;
  direction: Direction;
  status: "pendente" | "baixado" | "cancelado";
};

export type ReconciliationCandidate = {
  titleId: string;
  recordId: string;
  score: number;
  amountDifference: number;
  evidence: string[];
};

export type FinancialMatchResult = {
  title: FinancialTitle;
  record?: FinancialRecord;
  status: "matched" | "pending_review" | "exception" | "no_match";
  confidence: "high" | "medium" | "none";
  amountDifference: number;
  candidates: ReconciliationCandidate[];
  reasons: string[];
};

export type BidirectionalMatchOptions = {
  maxDaysTolerance?: number;
  autoMatchMinimumScore?: number;
};

const cents = (value: number) => Number.isFinite(value) ? Math.round(value * 100) : NaN;

function parseIsoDate(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const timestamp = Date.parse(value + "T00:00:00Z");
  if (!Number.isFinite(timestamp)) return null;
  const parsed = new Date(timestamp);
  const roundTrip = [
    parsed.getUTCFullYear().toString().padStart(4, "0"),
    (parsed.getUTCMonth() + 1).toString().padStart(2, "0"),
    parsed.getUTCDate().toString().padStart(2, "0")
  ].join("-");
  return roundTrip === value ? timestamp : null;
}

function dayDistance(a: string, b: string): number | null {
  const left = parseIsoDate(a);
  const right = parseIsoDate(b);
  if (left === null || right === null) return null;
  return Math.abs(Math.round((left - right) / 86_400_000));
}

/**
 * Bidirectional, conservative matching proposal engine.
 * It never mutates records or authorizes a settlement.
 * Automatic matches require exact value, compatible direction, a unique
 * top-ranked candidate on both sides, and either a document or counterparty
 * identity signal. Amount differences are always routed to manual review.
 */
export function matchFinancialTitlesWithRecords(
  titles: FinancialTitle[],
  records: FinancialRecord[],
  options: BidirectionalMatchOptions = {}
): FinancialMatchResult[] {
  // Janela única da fachada (lote 4): opção legada não redefine a régua
  // da Rubi contra mesa/Central.
  const maxDays = RECONCILIATION_RULE.windowDays;
  const minimumScore = options.autoMatchMinimumScore ?? 90;
  // The scoring model is additive: document (55) + counterparty (35) +
  // exact amount (30) + same date (10), for a maximum of 130.
  if (!Number.isInteger(minimumScore) || minimumScore < 1 || minimumScore > 130) {
    throw new Error("autoMatchMinimumScore must be between 1 and 130.");
  }

  const eligibleTitles = titles.filter((title) => title.status === "pendente");
  // P0: agregado nunca casa título a título, nem como candidato da Rubi.
  const eligibleRecords = records.filter((record) => isPendingMovement(record) && record.status === "pendente" && isEligibleForTitleMatch(record.description));
  const candidatesByTitle = new Map<string, ReconciliationCandidate[]>();

  for (const title of eligibleTitles) {
    const titleAmount = cents(title.amount);
    const identity = {
      documentNumber: title.documentNumber, ourNumber: title.ourNumber,
      names: [title.counterpartyName, title.counterpartyLegalName],
      counterpartyDoc: title.counterpartyDoc,
    };
    const candidates: ReconciliationCandidate[] = [];

    for (const record of eligibleRecords) {
      if (record.direction !== title.direction) continue;
      const recordAmount = cents(record.amount);
      if (!Number.isSafeInteger(titleAmount) || titleAmount <= 0 || !Number.isSafeInteger(recordAmount) || recordAmount < 0) continue;
      const distance = dayDistance(record.date, title.dueDate);
      if (distance === null || distance > maxDays) continue;

      // Sinal de contraparte único da fachada (mesmo limiar da mesa).
      const signal = counterpartySignal(record.description, identity);
      const docMatch = signal === "documento" || signal === "nosso_numero" || signal === "documento_contraparte";
      const nameMatch = signal === "contraparte";
      const accountDivergent = accountCompatibility(title.bankAccount, record) === "divergente";
      const differenceCents = recordAmount - titleAmount;
      const amountDifference = differenceCents / 100;
      const exactAmount = differenceCents === 0;
      const evidence: string[] = [];
      if (docMatch) evidence.push("document_reference");
      if (nameMatch) evidence.push("counterparty_name");
      if (accountDivergent) evidence.push("account_mismatch");
      if (exactAmount) evidence.push("exact_amount");
      if (distance === 0) evidence.push("same_date");
      else evidence.push("date_window");

      let score = 0;
      if (docMatch) score += 55;
      if (nameMatch) score += 35;
      if (exactAmount) score += 30;
      if (distance === 0) score += 10;
      else score += Math.max(0, 5 - distance);
      if (!exactAmount && (docMatch || nameMatch)) score = Math.min(score, 65);
      // Conta divergente real: nunca match automático, revisão nomeada.
      if (accountDivergent) score = Math.min(score, 65);
      if (score > 0) candidates.push({ titleId: title.id, recordId: record.id, score, amountDifference, evidence });
    }

    candidates.sort((a, b) => b.score - a.score || a.recordId.localeCompare(b.recordId));
    candidatesByTitle.set(title.id, candidates);
  }

  const candidatesByRecord = new Map<string, ReconciliationCandidate[]>();
  for (const candidates of candidatesByTitle.values()) {
    for (const candidate of candidates) {
      const list = candidatesByRecord.get(candidate.recordId) ?? [];
      list.push(candidate);
      candidatesByRecord.set(candidate.recordId, list);
    }
  }

  const reservedTitles = new Set<string>();
  const reservedRecords = new Set<string>();
  const accepted: ReconciliationCandidate[] = [];
  const allCandidates = [...candidatesByTitle.values()].flat()
    .sort((a, b) => b.score - a.score || a.titleId.localeCompare(b.titleId) || a.recordId.localeCompare(b.recordId));

  for (const candidate of allCandidates) {
    if (candidate.score < minimumScore || candidate.amountDifference !== 0) continue;
    const titleCandidates = candidatesByTitle.get(candidate.titleId) ?? [];
    const recordCandidates = candidatesByRecord.get(candidate.recordId) ?? [];
    const titleTop = titleCandidates[0]?.score;
    const recordTop = Math.max(0, ...recordCandidates.map((item) => item.score));
    const titleTied = titleCandidates.filter((item) => item.score === titleTop).length !== 1;
    const recordTied = recordCandidates.filter((item) => item.score === recordTop).length !== 1;
    if (candidate.score !== titleTop || candidate.score !== recordTop || titleTied || recordTied) continue;
    if (reservedTitles.has(candidate.titleId) || reservedRecords.has(candidate.recordId)) continue;
    reservedTitles.add(candidate.titleId);
    reservedRecords.add(candidate.recordId);
    accepted.push(candidate);
  }

  const recordById = new Map(eligibleRecords.map((record) => [record.id, record]));
  return eligibleTitles.map((title) => {
    const candidates = candidatesByTitle.get(title.id) ?? [];
    const chosen = accepted.find((candidate) => candidate.titleId === title.id);
    if (chosen) {
      return {
        title, record: recordById.get(chosen.recordId), status: "matched" as const,
        confidence: "high" as const, amountDifference: 0, candidates,
        reasons: ["Unique high-confidence candidate.", ...chosen.evidence]
      };
    }
    if (!candidates.length) {
      return {
        title, status: "no_match" as const, confidence: "none" as const,
        amountDifference: 0, candidates, reasons: ["No compatible pending bank movement found."]
      };
    }
    const best = candidates[0];
    const bestTies = candidates.filter((candidate) => candidate.score === best.score);
    const contested = bestTies.length > 1 || (candidatesByRecord.get(best.recordId) ?? []).filter((candidate) => candidate.score === best.score).length > 1;
    const amountMismatch = best.amountDifference !== 0;
    return {
      title, status: "pending_review" as const, confidence: "medium" as const,
      amountDifference: best.amountDifference, candidates,
      reasons: [
        contested ? "Ambiguous candidate: competing title or movement." : "Candidate does not meet automatic matching rules.",
        ...(amountMismatch ? ["Amount mismatch: manual review required; never auto-settle."] : []),
        ...best.evidence
      ]
    };
  });
}
