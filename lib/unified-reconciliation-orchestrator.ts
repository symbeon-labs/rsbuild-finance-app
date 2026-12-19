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
  counterpartIds: string[];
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
  counterpartIds: string[];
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
  if (!item || typeof item !== "object") return "INVALID_OBSERVATION";
  if (!ENGINE_ORDER.includes(item.engine)) return "INVALID_ENGINE";
  if (item.organizationId !== organizationId) return "TENANT_MISMATCH";
  if (typeof item.subjectId !== "string" || !item.subjectId.trim()) return "MISSING_SUBJECT";
  if (!["entrada", "saída"].includes(item.direction)) return "INVALID_DIRECTION";
  if (!["MATCH", "REVIEW", "NO_MATCH", "CONFLICT"].includes(item.outcome)) return "INVALID_OUTCOME";
  if (!Number.isSafeInteger(item.amountMinor) || item.amountMinor < 0) return "INVALID_AMOUNT_MINOR";
  if (!Array.isArray(item.counterpartIds) || item.counterpartIds.some(id => typeof id !== "string" || !id.trim())) {
    return "INVALID_COUNTERPARTS";
  }
  if (item.outcome === "MATCH" && item.counterpartIds.length === 0) return "MATCH_WITHOUT_COUNTERPART";
  if (item.outcome !== "MATCH" && item.counterpartIds.length > 0) return "COUNTERPARTS_WITHOUT_MATCH";
  if (!Array.isArray(item.evidence)) return "INVALID_EVIDENCE";
  return null;
}

/** No score voting: agreement requires two distinct engines and evidence for each match. */
export function runUroShadow(input: UroShadowInput): UroShadowResult {
  if (!input || typeof input !== "object") throw new Error("input is required.");
  if (typeof input.runId !== "string" || !input.runId.trim()) throw new Error("runId is required.");
  if (typeof input.organizationId !== "string" || !input.organizationId.trim()) {
    throw new Error("organizationId is required.");
  }
  if (!Array.isArray(input.observations)) throw new Error("observations must be an array.");

  // Group by subject, not pair, so competing counterparties cannot both agree.
  const grouped = new Map<string, UroEngineObservation[]>();
  const decisions: UroDecision[] = [];

  for (const item of input.observations) {
    const invalid = validateObservation(item, input.organizationId);
    if (invalid) {
      decisions.push({
        organizationId: input.organizationId,
        subjectId: typeof item?.subjectId === "string" ? item.subjectId : "INVALID_SUBJECT",
        counterpartIds: Array.isArray(item?.counterpartIds) ? item.counterpartIds.filter(id => typeof id === "string") : [],
        status: "REJECTED",
        participatingEngines: ENGINE_ORDER.includes(item?.engine) ? [item.engine] : [],
        supportingEngines: [],
        evidence: Array.isArray(item?.evidence) ? item.evidence : [],
        reasons: [invalid],
        settlementAuthorized: false
      });
      continue;
    }
    const list = grouped.get(item.subjectId) ?? [];
    list.push(item);
    grouped.set(item.subjectId, list);
  }

  for (const [subjectId, items] of grouped) {
    const engines = unique(items.map(x => x.engine)).sort((a,b) => ENGINE_ORDER.indexOf(a)-ENGINE_ORDER.indexOf(b));
    const matchingItems = items.filter(x => x.outcome === "MATCH");
    const supporting = unique(matchingItems.map(x => x.engine))
      .sort((a,b) => ENGINE_ORDER.indexOf(a)-ENGINE_ORDER.indexOf(b));
    const candidateSets = unique(matchingItems.map(x => [...x.counterpartIds].sort().join("\\u001f")));
    const candidateIds = unique(matchingItems.flatMap(x => x.counterpartIds));
    const hardConflict = items.some(x => x.outcome === "CONFLICT") ||
      unique(items.map(x => x.direction)).length > 1 ||
      unique(items.map(x => x.amountMinor)).length > 1 ||
      candidateSets.length > 1;
    const hasReview = items.some(x => x.outcome === "REVIEW");
    const hasNoMatch = items.some(x => x.outcome === "NO_MATCH");
    const allMatch = items.every(x => x.outcome === "MATCH");
    const allMatchesHaveEvidence = matchingItems.length > 0 &&
      matchingItems.every(x => x.evidence.length > 0 &&
        x.evidence.every(e => typeof e.code === "string" && e.code.trim() &&
          typeof e.description === "string" && e.description.trim()));

    let status: UroDecisionStatus;
    if (hardConflict) status = "CONFLICT";
    else if (hasReview || (supporting.length > 0 && hasNoMatch)) status = "AMBIGUOUS";
    else if (!allMatchesHaveEvidence) status = "INSUFFICIENT_EVIDENCE";
    else if (allMatch && supporting.length >= 2) status = "AGREEMENT";
    else if (supporting.length > 0) status = "PARTIAL_AGREEMENT";
    else status = "INSUFFICIENT_EVIDENCE";

    decisions.push({
      organizationId: input.organizationId, subjectId,
      counterpartIds: candidateIds,
      status, participatingEngines: engines, supportingEngines: supporting,
      evidence: items.flatMap(x => x.evidence),
      reasons: unique(items.flatMap(x => x.reasons ?? [])),
      settlementAuthorized: false
    });
  }

  decisions.sort((a,b) => a.subjectId.localeCompare(b.subjectId) ||
    a.counterpartIds.join("|").localeCompare(b.counterpartIds.join("|")));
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
