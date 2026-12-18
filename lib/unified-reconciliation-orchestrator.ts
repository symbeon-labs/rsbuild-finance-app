/**
 * URO v1 — deterministic shadow-mode decision core.
 *
 * Consolidates normalized observations from existing engines only. It does
 * not invoke engines, mutate financial data, reserve movements, or settle.
 */
export type UroEngineId = "bidirectional" | "bank_title" | "bank_omie";
export type UroObservationOutcome = "MATCH" | "REVIEW" | "NO_MATCH" | "CONFLICT";
export type UroDecisionStatus =
  | "AGREEMENT" | "PARTIAL_AGREEMENT" | "AMBIGUOUS"
  | "CONFLICT" | "INSUFFICIENT_EVIDENCE" | "REJECTED";

export type UroEvidence = { code: string; description: string; sourceRef?: string };
export type UroEngineObservation = {
  engine: UroEngineId;
  organizationId: string;
  subjectId: string;
  counterpartId: string | null;
  outcome: UroObservationOutcome;
  direction: "entrada" | "saída";
  amountMinor: number;
  evidence: UroEvidence[];
  reasons?: string[];
};
export type UroShadowInput = { runId: string; organizationId: string; observations: UroEngineObservation[] };
export type UroDecision = {
  organizationId: string;
  subjectId: string;
  counterpartId: string | null;
  status: UroDecisionStatus;
  participatingEngines: UroEngineId[];
  supportingEngines: UroEngineId[];
  evidence: UroEvidence[];
  reasons: string[];
  settlementAuthorized: false;
};
export type UroShadowResult = {
  runId: string;
  mode: "SHADOW";
  decisions: UroDecision[];
  metrics: {
    observations: number; decisions: number; agreements: number;
    partialAgreements: number; ambiguous: number; conflicts: number;
    insufficientEvidence: number; rejected: number;
  };
};

const ENGINE_ORDER: UroEngineId[] = ["bidirectional", "bank_title", "bank_omie"];
const unique = <T,>(values: T[]): T[] => [...new Set(values)];

function validateObservation(item: UroEngineObservation, organizationId: string): string | null {
  if (item.organizationId !== organizationId) return "TENANT_MISMATCH";
  if (!item.subjectId.trim()) return "MISSING_SUBJECT";
  if (!Number.isSafeInteger(item.amountMinor) || item.amountMinor < 0) return "INVALID_AMOUNT_MINOR";
  if (item.outcome === "MATCH" && !item.counterpartId) return "MATCH_WITHOUT_COUNTERPART";
  return null;
}

/** No score voting: agreement requires two distinct engines supporting one pair. */
export function runUroShadow(input: UroShadowInput): UroShadowResult {
  if (!input.runId.trim()) throw new Error("runId is required.");
  if (!input.organizationId.trim()) throw new Error("organizationId is required.");

  // Group by subject, not pair, so competing counterparties cannot both agree.
  const grouped = new Map<string, UroEngineObservation[]>();
  const decisions: UroDecision[] = [];

  for (const item of input.observations) {
    const invalid = validateObservation(item, input.organizationId);
    if (invalid) {
      decisions.push({
        organizationId: input.organizationId, subjectId: item.subjectId,
        counterpartId: item.counterpartId, status: "REJECTED",
        participatingEngines: [item.engine], supportingEngines: [],
        evidence: item.evidence ?? [], reasons: [invalid], settlementAuthorized: false
      });
      continue;
    }
    const list = grouped.get(item.subjectId) ?? [];
    list.push(item);
    grouped.set(item.subjectId, list);
  }

  for (const [subjectId, items] of grouped) {
    const engines = unique(items.map(x => x.engine)).sort((a,b) => ENGINE_ORDER.indexOf(a)-ENGINE_ORDER.indexOf(b));
    const supporting = unique(items.filter(x => x.outcome === "MATCH").map(x => x.engine))
      .sort((a,b) => ENGINE_ORDER.indexOf(a)-ENGINE_ORDER.indexOf(b));
    const candidateIds = unique(items.filter(x => x.outcome === "MATCH").map(x => x.counterpartId!));
    const hardConflict = items.some(x => x.outcome === "CONFLICT") ||
      unique(items.map(x => x.direction)).length > 1 ||
      unique(items.map(x => x.amountMinor)).length > 1 ||
      candidateIds.length > 1;
    const hasReview = items.some(x => x.outcome === "REVIEW");
    const hasNoMatch = items.some(x => x.outcome === "NO_MATCH");
    const allMatch = items.every(x => x.outcome === "MATCH");
    let status: UroDecisionStatus;
    if (hardConflict) status = "CONFLICT";
    else if (hasReview || (supporting.length > 0 && hasNoMatch)) status = "AMBIGUOUS";
    else if (allMatch && supporting.length >= 2) status = "AGREEMENT";
    else if (supporting.length > 0) status = "PARTIAL_AGREEMENT";
    else status = "INSUFFICIENT_EVIDENCE";

    decisions.push({
      organizationId: input.organizationId, subjectId,
      counterpartId: candidateIds.length === 1 ? candidateIds[0] : null,
      status, participatingEngines: engines, supportingEngines: supporting,
      evidence: items.flatMap(x => x.evidence),
      reasons: unique(items.flatMap(x => x.reasons ?? [])),
      settlementAuthorized: false
    });
  }

  decisions.sort((a,b) => a.subjectId.localeCompare(b.subjectId) ||
    (a.counterpartId ?? "").localeCompare(b.counterpartId ?? ""));
  const count = (status: UroDecisionStatus) => decisions.filter(x => x.status === status).length;
  return {
    runId: input.runId, mode: "SHADOW", decisions,
    metrics: {
      observations: input.observations.length, decisions: decisions.length,
      agreements: count("AGREEMENT"), partialAgreements: count("PARTIAL_AGREEMENT"),
      ambiguous: count("AMBIGUOUS"), conflicts: count("CONFLICT"),
      insufficientEvidence: count("INSUFFICIENT_EVIDENCE"), rejected: count("REJECTED")
    }
  };
}
