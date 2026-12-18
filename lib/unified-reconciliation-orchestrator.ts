/**
 * URO v1 — deterministic shadow-mode decision core.
 *
 * This module only consolidates normalized observations produced by existing
 * reconciliation engines. It does not invoke engines, mutate financial data,
 * reserve movements, or authorize settlement.
 */

export type UroEngineId = "bidirectional" | "bank_title" | "bank_omie";
export type UroObservationOutcome = "MATCH" | "REVIEW" | "NO_MATCH" | "CONFLICT";
export type UroDecisionStatus =
  | "AGREEMENT"
  | "PARTIAL_AGREEMENT"
  | "AMBIGUOUS"
  | "CONFLICT"
  | "INSUFFICIENT_EVIDENCE"
  | "REJECTED";

export type UroEvidence = {
  code: string;
  description: string;
  sourceRef?: string;
};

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

export type UroShadowInput = {
  runId: string;
  organizationId: string;
  observations: UroEngineObservation[];
};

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
    observations: number;
    decisions: number;
    agreements: number;
    partialAgreements: number;
    ambiguous: number;
    conflicts: number;
    insufficientEvidence: number;
    rejected: number;
  };
};

const ENGINE_ORDER: UroEngineId[] = ["bidirectional", "bank_title", "bank_omie"];

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function stableKey(observation: UroEngineObservation): string {
  return [observation.subjectId, observation.counterpartId ?? "∅"].join("::");
}

function validateObservation(
  observation: UroEngineObservation,
  organizationId: string
): string | null {
  if (observation.organizationId !== organizationId) return "TENANT_MISMATCH";
  if (!observation.subjectId.trim()) return "MISSING_SUBJECT";
  if (!Number.isSafeInteger(observation.amountMinor) || observation.amountMinor < 0) {
    return "INVALID_AMOUNT_MINOR";
  }
  if (observation.outcome === "MATCH" && !observation.counterpartId) {
    return "MATCH_WITHOUT_COUNTERPART";
  }
  return null;
}

/**
 * Consolidates engine observations without allowing score-based voting.
 * A financial match is agreed only when at least two distinct engines support
 * the same pair and all observations for that pair are compatible.
 */
export function runUroShadow(input: UroShadowInput): UroShadowResult {
  if (!input.runId.trim()) throw new Error("runId is required.");
  if (!input.organizationId.trim()) throw new Error("organizationId is required.");

  const grouped = new Map<string, UroEngineObservation[]>();
  const rejected: UroDecision[] = [];

  for (const observation of input.observations) {
    const invalidReason = validateObservation(observation, input.organizationId);
    if (invalidReason) {
      rejected.push({
        organizationId: input.organizationId,
        subjectId: observation.subjectId,
        counterpartId: observation.counterpartId,
        status: "REJECTED",
        participatingEngines: [observation.engine],
        supportingEngines: [],
        evidence: observation.evidence ?? [],
        reasons: [invalidReason],
        settlementAuthorized: false
      });
      continue;
    }

    const key = stableKey(observation);
    const list = grouped.get(key) ?? [];
    list.push(observation);
    grouped.set(key, list);
  }

  const decisions: UroDecision[] = [...grouped.values()].map((items) => {
    const first = items[0];
    const engines = unique(items.map((item) => item.engine))
      .sort((a, b) => ENGINE_ORDER.indexOf(a) - ENGINE_ORDER.indexOf(b));
    const supporting = unique(items.filter((item) => item.outcome === "MATCH").map((item) => item.engine))
      .sort((a, b) => ENGINE_ORDER.indexOf(a) - ENGINE_ORDER.indexOf(b));
    const hasHardConflict = items.some((item) => item.outcome === "CONFLICT") ||
      unique(items.map((item) => item.direction)).length > 1 ||
      unique(items.map((item) => item.amountMinor)).length > 1;
    const hasReview = items.some((item) => item.outcome === "REVIEW");
    const hasNoMatch = items.some((item) => item.outcome === "NO_MATCH");
    const allMatch = items.every((item) => item.outcome === "MATCH");
    const evidence = items.flatMap((item) => item.evidence);
    const reasons = unique(items.flatMap((item) => item.reasons ?? []));

    let status: UroDecisionStatus;
    if (hasHardConflict) {
      status = "CONFLICT";
    } else if (hasReview || (supporting.length > 0 && hasNoMatch)) {
      status = "AMBIGUOUS";
    } else if (allMatch && supporting.length >= 2) {
      status = "AGREEMENT";
    } else if (supporting.length > 0) {
      status = "PARTIAL_AGREEMENT";
    } else {
      status = "INSUFFICIENT_EVIDENCE";
    }

    return {
      organizationId: input.organizationId,
      subjectId: first.subjectId,
      counterpartId: first.counterpartId,
      status,
      participatingEngines: engines,
      supportingEngines: supporting,
      evidence,
      reasons,
      settlementAuthorized: false
    };
  });

  decisions.push(...rejected);
  decisions.sort((a, b) =>
    a.subjectId.localeCompare(b.subjectId) ||
    (a.counterpartId ?? "").localeCompare(b.counterpartId ?? "")
  );

  const count = (status: UroDecisionStatus) => decisions.filter((item) => item.status === status).length;
  return {
    runId: input.runId,
    mode: "SHADOW",
    decisions,
    metrics: {
      observations: input.observations.length,
      decisions: decisions.length,
      agreements: count("AGREEMENT"),
      partialAgreements: count("PARTIAL_AGREEMENT"),
      ambiguous: count("AMBIGUOUS"),
      conflicts: count("CONFLICT"),
      insufficientEvidence: count("INSUFFICIENT_EVIDENCE"),
      rejected: count("REJECTED")
    }
  };
}
