import {
  AGGREGATE_NATURES,
  classifyMovementNature,
  type MovementNature,
} from "./movement-nature";

/**
 * Fachada única da régua de conciliação (auditoria 2026-12-22).
 *
 * Antes havia quatro motores com definições próprias de exato/janela/
 * tolerância e só a mesa filtrava movimento agregado — um resumo SafraPay
 * ou tarifa podia virar "pronto para baixar" via matchTitlesWithRecords,
 * suggestBankTitleMatches ou pelo motor bidirecional da Rubi.
 *
 * A régua da mesa está CONGELADA e é a referência: janela de 14 dias,
 * aproximado até 5% (piso R$ 5), exato = mesmo centavo, agregado nunca
 * casa título a título. Mesa, Central e Rubi consomem esta definição;
 * nenhum motor redefine esses números localmente.
 */

export const RECONCILIATION_RULE = {
  /** Janela movimento × vencimento (ou data da baixa, se liquidado). */
  windowDays: 14,
  /** Tolerância percentual do candidato aproximado (mesa). */
  approxTolerancePercent: 5,
  /** Piso em R$ da tolerância do aproximado (mesa). */
  approxToleranceFloor: 5,
  /** Máximo de candidatos exibidos por movimento. */
  candidateLimit: 3,
  /** Sufixos societários ignorados ao casar contraparte. */
  ignoredIdentityTokens: [
    "ltda", "eireli", "alimentos", "comercio", "atacado", "varejo", "distribuidora",
  ],
  /**
   * Sub-janela do agrupado (vários movimentos somando um título): exige
   * proximidade maior que a janela geral para não somar ruído distante.
   */
  groupedWindowDays: 7,
} as const;

/** Naturezas agregadas: trilha própria, nunca sugestão/pronto título a título. */
export { AGGREGATE_NATURES, classifyMovementNature };
export type { MovementNature };

export function isAggregateMovement(description: string): boolean {
  return AGGREGATE_NATURES.has(classifyMovementNature(description ?? ""));
}

/** Elegível para casamento título a título / lançamento a lançamento. */
export function isEligibleForTitleMatch(description: string): boolean {
  return !isAggregateMovement(description);
}

/** Exato = mesmo centavo (sinal ignorado). Sem tolerância escondida. */
export function isExactAmount(a: number, b: number): boolean {
  return (
    Number.isFinite(a) &&
    Number.isFinite(b) &&
    Math.round(Math.abs(a) * 100) === Math.round(Math.abs(b) * 100)
  );
}

/** Limite R$ do candidato aproximado para um valor de título. */
export function approxToleranceLimit(
  titleAmount: number,
  config: { approxTolerancePercent: number; approxToleranceFloor: number } = RECONCILIATION_RULE
): number {
  return Math.max(
    config.approxToleranceFloor,
    (Math.abs(titleAmount) * config.approxTolerancePercent) / 100
  );
}

/** Dentro da janela congelada (dias absolutos, datas YYYY-MM-DD). */
export function withinWindow(
  movementDate: string,
  referenceDate: string,
  windowDays: number = RECONCILIATION_RULE.windowDays
): boolean {
  const days =
    Math.abs(Date.parse(`${movementDate}T00:00:00Z`) - Date.parse(`${referenceDate}T00:00:00Z`)) /
    86_400_000;
  return Number.isFinite(days) && days <= windowDays;
}

export type ReadyKind = "conferir" | "baixar" | null;

/**
 * Único candidato exato: título já liquidado no Omie é CONFERIR (decisão
 * sem nova baixa); título em aberto/parcial é BAIXAR. Nunca misturar os
 * dois num contador só — era a origem do "pronto" inflado na Central.
 */
export function readyKind(
  candidates: ReadonlyArray<{ confidence: string; title: { status?: string } }> | undefined
): ReadyKind {
  if (!candidates || candidates.length !== 1 || candidates[0].confidence !== "exato") return null;
  if (candidates[0].title.status === "baixado") return "conferir";
  if (candidates[0].title.status === "cancelado") return null;
  return "baixar";
}

export type ReadyCounters = {
  /** Exatos únicos no total (conferir + baixar) — compatibilidade. */
  readyCount: number;
  readyAmount: number;
  /** Exato contra título já liquidado: confirmar conferência, sem baixa. */
  conferenceCount: number;
  conferenceAmount: number;
  /** Exato contra título em aberto: pronto para baixar. */
  settleCount: number;
  settleAmount: number;
};

/** Fonte única dos contadores ready — mesa e Central leem daqui. */
export function countReady(
  records: ReadonlyArray<{ id: string; amount: number; description: string }>,
  candidatesByBankId: Map<
    string,
    ReadonlyArray<{ confidence: string; title: { status?: string } }>
  >
): ReadyCounters {
  const counters: ReadyCounters = {
    readyCount: 0, readyAmount: 0,
    conferenceCount: 0, conferenceAmount: 0,
    settleCount: 0, settleAmount: 0,
  };
  for (const record of records) {
    if (isAggregateMovement(record.description)) continue;
    const kind = readyKind(candidatesByBankId.get(record.id));
    if (!kind) continue;
    const amount = Math.abs(record.amount);
    counters.readyCount += 1;
    counters.readyAmount += amount;
    if (kind === "conferir") {
      counters.conferenceCount += 1;
      counters.conferenceAmount += amount;
    } else {
      counters.settleCount += 1;
      counters.settleAmount += amount;
    }
  }
  return counters;
}

/**
 * Memória da baixa: a rota confirm recebe justification (memória do motor)
 * e observation (rótulo da UI); o RPC persiste uma observação só. Antes a
 * rota ignorava a justification e a memória se perdia na baixa. Memória
 * vem primeiro, nunca é cortada pelo rótulo.
 */
export function resolveAllocationObservation(body: {
  justification?: unknown;
  observation?: unknown;
}): string | null {
  const justification = typeof body.justification === "string" ? body.justification.trim() : "";
  const observation = typeof body.observation === "string" ? body.observation.trim() : "";
  const merged = [justification, observation].filter(Boolean).join(" · ");
  return merged ? merged.slice(0, 1000) : null;
}
