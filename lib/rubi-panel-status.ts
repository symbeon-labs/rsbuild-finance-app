import type { RubiExpression } from "./assistant-motion";
import {
  expressionForDecisionAction,
  resolveExpressionWithDecision
} from "./rubi-expression-decision";
import type { ReasoningChain } from "./rubi-reasoning-chain";

export type RubiPanelStatus = {
  unreadNotifications: number | null;
  pendingProposals: number | null;
};

export function rubiPanelAttention(status: RubiPanelStatus): number | null {
  if (status.unreadNotifications === null && status.pendingProposals === null) return null;
  return (status.unreadNotifications ?? 0) + (status.pendingProposals ?? 0);
}

export function rubiCentralState(status: RubiPanelStatus): "observando" | "aguardando" {
  return (rubiPanelAttention(status) ?? 0) > 0 ? "aguardando" : "observando";
}

export function rubiPanelLine(status: RubiPanelStatus): string {
  const parts: string[] = [];
  if (status.pendingProposals !== null) {
    parts.push(status.pendingProposals === 0
      ? "nenhuma proposta aguardando decisão"
      : `${status.pendingProposals} ${status.pendingProposals === 1 ? "proposta aguardando" : "propostas aguardando"} sua decisão`);
  }
  if (status.unreadNotifications !== null) {
    parts.push(status.unreadNotifications === 0
      ? "nenhum aviso não lido para você"
      : `${status.unreadNotifications} ${status.unreadNotifications === 1 ? "aviso não lido" : "avisos não lidos"} para você`);
  }
  return parts.length ? `Painel da Rubi: ${parts.join(" · ")}.` : "Painel da Rubi conectado às notificações.";
}

/**
 * Expressão da mãe na Central RSBUILD, só de estado real da cadeia:
 * fila aguardando humano > proposta na mesa >
 * atenção do painel > observando. Nunca finge pensamento.
 */
export function rubiExpressionFromChain(
  chain: ReasoningChain | null,
  status: RubiPanelStatus,
  decision?: { action: string | null; confidence: number | null } | null
): RubiExpression {
  const deterministic = rubiExpressionDeterministic(chain, status);
  const proposed = expressionForDecisionAction(decision?.action);
  if (!proposed || decision?.confidence == null) return deterministic;
  return resolveExpressionWithDecision({
    deterministic,
    proposal: {
      expression: proposed,
      confidence: decision.confidence,
      reason: "contexto real do Despertar registrado"
    }
  }).expression;
}

function rubiExpressionDeterministic(
  chain: ReasoningChain | null,
  status: RubiPanelStatus
): RubiExpression {
  const humano = chain?.steps.find((step) => step.id === "humano");
  const proposta = chain?.steps.find((step) => step.id === "proposta");
  if (humano?.state === "current") return "aguardando";
  if (proposta?.state === "current") return "propondo";
  // Cadeia antiga já decidida não prende a expressão em "concluido":
  // concluído é transitório pós-ação (ver palco), nunca estado permanente
  // de uma cadeia histórica. Sem fato atual, volta à base do painel.
  return rubiCentralState(status);
}
