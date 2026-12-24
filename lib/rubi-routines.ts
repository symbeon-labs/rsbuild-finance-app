/**
 * Rotinas reais da Rubi: verificação determinística do workspace
 * (pendências, propostas, documentos) executada de verdade e registrada
 * na auditoria — o terminal mostra o registro do que ela verificou,
 * nunca uma simulação. Movimento ambiente é presença; registro é fato.
 */

export const RUBI_ROUTINE_EVENT = "rubi.routine.check";

/** Intervalo mínimo entre verificações registradas por workspace. */
export const RUBI_ROUTINE_INTERVAL_MS = 30 * 60 * 1000;

export type RubiRoutineFacts = {
  pendingMovements: number;
  reconciledMovements: number;
  pendingProposals: number;
  documentsToReview: number;
};

/** A rotina só roda (e registra) quando o intervalo venceu. */
export function routineCheckDue(lastCheckAt: string | null | undefined, now = new Date()): boolean {
  if (!lastCheckAt) return true;
  const last = Date.parse(lastCheckAt);
  if (Number.isNaN(last)) return true;
  return now.getTime() - last >= RUBI_ROUTINE_INTERVAL_MS;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

export function sanitizeRoutineFacts(raw: Record<string, unknown> | null | undefined): RubiRoutineFacts {
  const meta = raw ?? {};
  return {
    pendingMovements: count(meta.pendingMovements),
    reconciledMovements: count(meta.reconciledMovements),
    pendingProposals: count(meta.pendingProposals),
    documentsToReview: count(meta.documentsToReview)
  };
}

/** Linha honesta da verificação: só contagens reais, sem fingir ação. */
export function formatRoutineCheck(facts: RubiRoutineFacts): string {
  const parts: string[] = [];
  if (facts.pendingMovements > 0) parts.push(`${facts.pendingMovements} movimento(s) pendente(s)`);
  if (facts.pendingProposals > 0) parts.push(`${facts.pendingProposals} proposta(s) aguardando humano`);
  if (facts.documentsToReview > 0) parts.push(`${facts.documentsToReview} documento(s) a conferir`);
  if (parts.length === 0) {
    return facts.reconciledMovements > 0
      ? `Rotina · verificação do workspace: nada pendente · ${facts.reconciledMovements} conciliado(s)`
      : "Rotina · verificação do workspace: nada pendente";
  }
  return `Rotina · verificação do workspace: ${parts.join(" · ")}`;
}
