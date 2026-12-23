/**
 * Despertar governado da Rubi mãe: quando vale gastar Decisão/Conversa.
 * Fato determinístico igual ao último despertar, com proposta equivalente
 * ainda pendente (ou observação sem ação), não chama inteligência nenhuma:
 * registra observação auditada e pronto. Mudança relevante ou sinal
 * acionável novo acorda de verdade.
 */
import { deterministicGovernanceAction, type DeterministicGovernanceSummary } from "./jev-governance";
import { canonicalJson, sha256Hex } from "./mother-proposal";

/** 12:15 UTC = 09:15 America/Bahia (UTC-3, sem horário de verão). */
export const MOTHER_WAKE_CRON_UTC = "15 12 * * *";
export const MOTHER_WAKE_HOUR_UTC = 12;
export const MOTHER_WAKE_MINUTE_UTC = 15;

export function nextMotherWakeAt(now: Date = new Date()): Date {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), MOTHER_WAKE_HOUR_UTC, MOTHER_WAKE_MINUTE_UTC, 0, 0));
  if (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

export function deterministicFingerprint(summary: DeterministicGovernanceSummary): string {
  return sha256Hex(canonicalJson(summary));
}

export type MotherWakeOutcome =
  | "proposal_created"
  | "proposal_reused"
  | "no_change"
  | "no_actionable_signal"
  | "rejected";

export interface LastMotherWake {
  fingerprint: string | null;
  outcome: string | null;
  proposalId: string | null;
  occurredAt: string | null;
}

export function decideMotherWake(input: {
  summary: DeterministicGovernanceSummary;
  lastWake: LastMotherWake | null;
  /** Existe proposta pendente equivalente ao fato atual? */
  hasPendingEquivalent: boolean;
}): { consultIntelligences: boolean; outcome: "consult" | "no_change" | "no_actionable_signal"; fingerprint: string; actionable: boolean } {
  const fingerprint = deterministicFingerprint(input.summary);
  const actionable = deterministicGovernanceAction(input.summary) !== "aguardar";
  const unchanged = input.lastWake?.fingerprint === fingerprint;

  if (unchanged && input.hasPendingEquivalent) {
    return { consultIntelligences: false, outcome: "no_change", fingerprint, actionable };
  }
  if (unchanged && !actionable) {
    return { consultIntelligences: false, outcome: "no_actionable_signal", fingerprint, actionable };
  }
  if (unchanged && input.lastWake?.outcome === "no_change") {
    return { consultIntelligences: false, outcome: "no_change", fingerprint, actionable };
  }
  // Primeira observação sem sinal acionável: observa e registra, sem gastar.
  if (!input.lastWake && !actionable) {
    return { consultIntelligences: false, outcome: "no_actionable_signal", fingerprint, actionable };
  }
  return { consultIntelligences: true, outcome: "consult", fingerprint, actionable };
}
