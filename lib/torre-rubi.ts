/**
 * Torre de Controle ligada à Rubi: mesma fonte única da Central
 * (opsStats = motor da mesa + registro permanente), sem contador
 * recalculado na Torre. Estado e linha nascem do que ela está vendo.
 */

import type { TransparencyLine } from "./rubi-transparency";

/** Mesmo formato da fonte única da Central (opsStats), estrutural. */
export type TorreOpsStats = {
  movementsCount: number;
  pendingReviewCount: number;
  periodBalance: number;
  titlesOpenCount: number;
  titlesRegistryCount?: number;
  readyToSettleCount: number;
  readyToSettleAmount: number;
  readyToConferenceCount?: number;
  readyToConferenceAmount?: number;
  suggestedCount?: number;
  attentionCount: number;
  proofsPendingCount: number;
  ordersCount: number;
  totalBoxes: number;
  observedAt?: string;
};

export type TorreRubiState = "observando" | "propondo" | "aguardando";

export type TorreGauge = {
  id: string;
  label: string;
  value: string;
  hint: string;
  source: string;
  proportion?: number;
  alert?: boolean;
  target: string;
};

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

/** Número de tela nunca vira undefined/NaN: leitura parcial vira 0 honesto. */
export function safeTorreNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}
function safeCount(value: unknown): number { return Math.max(0, Math.round(safeTorreNumber(value))); }
function safeMoney(value: unknown): string { return Number.isFinite(value as number) ? brl.format(value as number) : "—"; }
export function sanitizeTorreStats(stats: TorreOpsStats): TorreOpsStats {
  return {
    movementsCount: safeCount(stats?.movementsCount),
    pendingReviewCount: safeCount(stats?.pendingReviewCount),
    periodBalance: safeTorreNumber(stats?.periodBalance),
    titlesOpenCount: safeCount(stats?.titlesOpenCount),
    titlesRegistryCount: stats?.titlesRegistryCount === undefined ? undefined : safeCount(stats.titlesRegistryCount),
    readyToSettleCount: safeCount(stats?.readyToSettleCount),
    readyToSettleAmount: safeTorreNumber(stats?.readyToSettleAmount),
    readyToConferenceCount: safeCount(stats?.readyToConferenceCount),
    readyToConferenceAmount: safeTorreNumber(stats?.readyToConferenceAmount),
    suggestedCount: safeCount(stats?.suggestedCount),
    attentionCount: safeCount(stats?.attentionCount),
    proofsPendingCount: safeCount(stats?.proofsPendingCount),
    ordersCount: safeCount(stats?.ordersCount),
    totalBoxes: safeCount(stats?.totalBoxes),
    observedAt: stats?.observedAt
  };
}

export function torreRubiState(input?: TorreOpsStats): TorreRubiState {
  if (!input) return "observando";
  const stats = sanitizeTorreStats(input);
  if (stats.readyToSettleCount > 0) return "propondo";
  if (stats.attentionCount > 0) return "aguardando";
  return "observando";
}

export function torreRubiLine(input: TorreOpsStats | undefined, loading: boolean): string {
  if (loading) return "Lendo a operação agora — a Torre mostra os números assim que a leitura terminar.";
  if (!input) return "Estou observando a operação. Nada executa sem sua aprovação.";
  const stats = sanitizeTorreStats(input);
  if (stats.readyToSettleCount > 0) {
    const n = stats.readyToSettleCount;
    return `${n} ${n === 1 ? "item pronto" : "itens prontos"} para baixa na mesa (${safeMoney(stats.readyToSettleAmount)}). A confirmação continua sendo sua.`;
  }
  if (stats.attentionCount > 0) {
    const n = stats.attentionCount;
    return `${n} ${n === 1 ? "item pede" : "itens pedem"} revisão na conciliação — divergência ou sem identificação.`;
  }
  return `${stats.pendingReviewCount} pendentes na mesa · ${stats.titlesOpenCount} títulos em aberto no registro. Sem proposta aguardando agora.`;
}

/** Mostradores de observabilidade: mesmos números da Central/mesa. */
export function torreGauges(input: TorreOpsStats): TorreGauge[] {
  const stats = sanitizeTorreStats(input);
  return [
    {
      id: "prontos",
      label: "prontos para baixa",
      value: String(stats.readyToSettleCount),
      hint: `${safeMoney(stats.readyToSettleAmount)} p/ baixar · ${stats.readyToConferenceCount ?? 0} exato(s) p/ conferir (já liquidado) · ${stats.suggestedCount ?? 0} com sugestão`,
      source: "motor da mesa de conciliação",
      alert: stats.attentionCount > 0,
      target: "conciliacao"
    },
    {
      id: "atencao",
      label: "divergências ou sem identificação",
      value: String(stats.attentionCount),
      hint: "Movimentos elegíveis sem sugestão — agregados ficam na trilha própria",
      source: "mesmo motor da mesa",
      alert: stats.attentionCount > 0,
      target: "conciliacao"
    },
    {
      id: "movimentos",
      label: "movimentações no período",
      value: String(stats.movementsCount),
      hint: `${stats.pendingReviewCount} pendentes na mesa · saldo no período ${safeMoney(stats.periodBalance)}`,
      source: "extratos importados no registro",
      proportion: stats.movementsCount ? Math.min(1, stats.pendingReviewCount / stats.movementsCount) : 0,
      target: "movimentacoes"
    },
    {
      id: "titulos",
      label: "títulos em aberto",
      value: String(stats.titlesOpenCount),
      hint: `de ${stats.titlesRegistryCount ?? stats.titlesOpenCount} títulos no registro permanente`,
      source: "registro permanente de títulos",
      proportion: stats.titlesRegistryCount ? Math.min(1, stats.titlesOpenCount / stats.titlesRegistryCount) : undefined,
      target: "baixas"
    }
  ];
}

export type TorreTransparencySummary = {
  pendingProposals: number;
  escalations: number;
  lastWakeAt: string | null;
  routines: number;
};

/** Resumo honesto do terminal real: só conta o que foi registrado. */
export function summarizeTorreTransparency(lines: TransparencyLine[]): TorreTransparencySummary {
  const wakes = lines.filter((l) => l.kind === "despertar").map((l) => l.at).sort();
  return {
    pendingProposals: lines.filter((l) => l.kind === "proposta" && /aguardando/.test(l.text)).length,
    escalations: lines.filter((l) => l.kind === "escalacao").length,
    lastWakeAt: wakes.length ? wakes[wakes.length - 1] : null,
    routines: lines.filter((l) => l.kind === "rotina").length
  };
}
