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

export function torreRubiState(stats?: TorreOpsStats): TorreRubiState {
  if (!stats) return "observando";
  if (stats.readyToSettleCount > 0) return "propondo";
  if (stats.attentionCount > 0) return "aguardando";
  return "observando";
}

export function torreRubiLine(stats: TorreOpsStats | undefined, loading: boolean): string {
  if (loading) return "Lendo a operação agora — a Torre mostra os números assim que a leitura terminar.";
  if (!stats) return "Estou observando a operação. Nada executa sem sua aprovação.";
  if (stats.readyToSettleCount > 0) {
    const n = stats.readyToSettleCount;
    return `${n} ${n === 1 ? "item pronto" : "itens prontos"} para baixa na mesa (${brl.format(stats.readyToSettleAmount)}). A confirmação continua sendo sua.`;
  }
  if (stats.attentionCount > 0) {
    const n = stats.attentionCount;
    return `${n} ${n === 1 ? "item pede" : "itens pedem"} revisão na conciliação — divergência ou sem identificação.`;
  }
  return `${stats.pendingReviewCount} pendentes na mesa · ${stats.titlesOpenCount} títulos em aberto no registro. Sem proposta aguardando agora.`;
}

/** Mostradores de observabilidade: mesmos números da Central/mesa. */
export function torreGauges(stats: TorreOpsStats): TorreGauge[] {
  return [
    {
      id: "prontos",
      label: "prontos para baixa",
      value: String(stats.readyToSettleCount),
      hint: `${brl.format(stats.readyToSettleAmount)} p/ baixar · ${stats.readyToConferenceCount ?? 0} exato(s) p/ conferir (já liquidado) · ${stats.suggestedCount ?? 0} com sugestão`,
      source: "motor da mesa de conciliação",
      alert: stats.attentionCount > 0,
      target: "conciliacao"
    },
    {
      id: "atencao",
      label: "divergências ou sem identificação",
      value: String(stats.attentionCount),
      hint: "Títulos que precisam de revisão manual",
      source: "mesmo motor da mesa",
      alert: stats.attentionCount > 0,
      target: "conciliacao"
    },
    {
      id: "movimentos",
      label: "movimentações no período",
      value: String(stats.movementsCount),
      hint: `${stats.pendingReviewCount} pendentes na mesa · saldo no período ${brl.format(stats.periodBalance)}`,
      source: "extratos importados no registro",
      proportion: stats.movementsCount ? stats.pendingReviewCount / stats.movementsCount : 0,
      target: "movimentacoes"
    },
    {
      id: "titulos",
      label: "títulos em aberto",
      value: String(stats.titlesOpenCount),
      hint: `de ${stats.titlesRegistryCount ?? stats.titlesOpenCount} títulos no registro permanente`,
      source: "registro permanente de títulos",
      proportion: stats.titlesRegistryCount ? stats.titlesOpenCount / stats.titlesRegistryCount : undefined,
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
