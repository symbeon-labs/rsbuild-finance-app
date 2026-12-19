import type { FinancialMatchResult } from "./reconciliation-engine";
import type { FinancialRecord, MatchResult, OmieRecord } from "./finance";
import type { BankMovement, BankTitleSuggestion } from "./bank-title-reconciliation";
import type { UroEngineObservation, UroEvidence } from "./unified-reconciliation-orchestrator";

function toMinor(amount: number): number {
  if (!Number.isFinite(amount)) return -1;
  const minor = Math.round(amount * 100);
  return Number.isSafeInteger(minor) ? minor : -1;
}

function evidence(code: string, description: string, sourceRef?: string): UroEvidence {
  return { code, description, ...(sourceRef ? { sourceRef } : {}) };
}

/** Adapter A: conservative bidirectional title ↔ bank movement proposals. */
export function adaptBidirectionalResults(
  organizationId: string,
  results: FinancialMatchResult[]
): UroEngineObservation[] {
  return results.map(result => {
    const record = result.record;
    const outcome = result.status === "matched" ? "MATCH"
      : result.status === "pending_review" ? "REVIEW"
      : result.status === "exception" ? "CONFLICT" : "NO_MATCH";
    const candidateIds = result.status === "matched" && record
      ? [record.id]
      : result.candidates.map(candidate => candidate.recordId);
    const evidenceItems = result.candidates.flatMap(candidate =>
      candidate.evidence.map(code => evidence(code, code, candidate.recordId))
    );
    if (record) evidenceItems.push(evidence("SELECTED_BANK_MOVEMENT", "Movimento selecionado pelo motor bidirecional", record.id));
    return {
      engine: "bidirectional" as const,
      organizationId,
      subjectId: result.title.id,
      counterpartIds: outcome === "MATCH" ? candidateIds : [],
      outcome,
      direction: result.title.direction,
      amountMinor: record ? toMinor(record.amount) : toMinor(result.title.amount),
      evidence: evidenceItems,
      reasons: result.reasons
    };
  });
}

/** Adapter B: title allocation suggestions, preserving grouped movement IDs. */
export function adaptBankTitleSuggestions(
  organizationId: string,
  suggestions: BankTitleSuggestion[],
  movements: BankMovement[]
): UroEngineObservation[] {
  const movementById = new Map(movements.map(movement => [movement.id, movement]));
  return suggestions.map(suggestion => {
    const proposedMovements = suggestion.movementIds.map(id => movementById.get(id)).filter(
      (movement): movement is BankMovement => Boolean(movement)
    );
    const hasAllMovements = proposedMovements.length === suggestion.movementIds.length;
    const isCandidate = ["exact", "partial", "grouped"].includes(suggestion.status);
    const outcome = suggestion.status === "ambiguous" || suggestion.status === "probable"
      ? "REVIEW" : isCandidate && hasAllMovements ? "MATCH" : "CONFLICT";
    const evidenceItems = [
      evidence("BANK_TITLE_" + suggestion.status.toUpperCase(), suggestion.reasons.join("; "), suggestion.titleId),
      ...proposedMovements.map(movement =>
        evidence("BANK_MOVEMENT", movement.description, movement.id)
      )
    ];
    return {
      engine: "bank_title" as const,
      organizationId,
      subjectId: suggestion.titleId,
      counterpartIds: outcome === "MATCH" ? [...suggestion.movementIds] : [],
      outcome,
      direction: suggestion.direction === "receivable" ? "entrada" as const : "saída" as const,
      amountMinor: suggestion.matchedMinor,
      evidence: evidenceItems,
      reasons: suggestion.reasons
    };
  });
}

export type BankOmieSubjectResolver = (bankRecord?: FinancialRecord, omieRecord?: OmieRecord) => string;

/**
 * Adapter C: bank ↔ Omie results. A caller must explicitly resolve a canonical
 * subject ID; this adapter never assumes bank and title IDs are interchangeable.
 */
export function adaptBankOmieResults(
  organizationId: string,
  results: { matched: MatchResult[]; unmatchedBank: FinancialRecord[]; unmatchedOmie: NonNullable<MatchResult["omieRecord"]>[] },
  resolveSubjectId: BankOmieSubjectResolver
): UroEngineObservation[] {
  const observations: UroEngineObservation[] = [];
  for (const match of results.matched) {
    const bank = match.bankRecord;
    const omie = match.omieRecord;
    if (!omie) continue;
    observations.push({
      engine: "bank_omie", organizationId,
      subjectId: resolveSubjectId(bank, omie),
      counterpartIds: [omie.id],
      outcome: match.matchType === "automatic" ? "MATCH" : "REVIEW",
      direction: bank.direction,
      amountMinor: toMinor(bank.amount),
      evidence: [evidence("BANK_OMIE_" + match.matchType.toUpperCase(), match.matchReason ?? "Correspondência bancária/Omie", omie.id)],
      reasons: match.matchReason ? [match.matchReason] : []
    });
  }
  for (const bank of results.unmatchedBank) {
    observations.push({
      engine: "bank_omie", organizationId,
      subjectId: resolveSubjectId(bank),
      counterpartIds: [],
      outcome: "NO_MATCH",
      direction: bank.direction,
      amountMinor: toMinor(bank.amount),
      evidence: [evidence("BANK_RECORD_UNMATCHED", bank.description, bank.id)]
    });
  }
  for (const omie of results.unmatchedOmie) {
    observations.push({
      engine: "bank_omie", organizationId,
      subjectId: resolveSubjectId(undefined, omie),
      counterpartIds: [],
      outcome: "NO_MATCH",
      direction: omie.direction,
      amountMinor: toMinor(omie.amount),
      evidence: [evidence("OMIE_RECORD_UNMATCHED", omie.description, omie.id)]
    });
  }
  return observations;
}
