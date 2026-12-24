/**
 * Regra aprovada por JX em 2026-12-24 (governança/interface):
 * botão da Central adaptativo ao alerta/estado, nomeando a próxima
 * ação certa com número do registro; conversa é secundária.
 * Documento: governanca-ia-rubi/05-interface-central-neuronios/
 * regra-botao-central-adaptativo-2026-12-24.md
 *
 * Ação principal contextual da Rubi: o botão diz o próximo passo real,
 * não "Falar com a Rubi". Conversa vira ação secundária.
 *
 * Prioridade pelo fato determinístico (mesma fonte da mesa/Central):
 * proposta aguardando humano → baixa pronta → conferência de exato já
 * liquidado → revisão/divergência → sugestão → pendentes → canhotos →
 * memória. Nada aqui executa: cada ação só abre a camada onde o humano
 * decide. Número sempre do registro lido; sem leitura, botão espera.
 */

export type RubiContextualFacts = {
  loading?: boolean;
  /** null/undefined = leitura ainda não chegou (não é zero). */
  readyToSettleCount?: number | null;
  readyToConferenceCount?: number | null;
  attentionCount?: number | null;
  suggestedCount?: number | null;
  pendingReviewCount?: number | null;
  proofsPendingCount?: number | null;
  /** Propostas da Rubi aguardando decisão humana neste workspace. */
  pendingProposals?: number | null;
};

export type RubiContextualTarget =
  | "propostas"
  | "conciliacao"
  | "canhotos"
  | "memoria"
  | "conversa"
  | "aguardando";

export type RubiContextualAction = {
  label: string;
  target: RubiContextualTarget;
  disabled: boolean;
  /** Por que este é o próximo passo (aria/tooltip, linguagem simples). */
  reason: string;
};

const fmt = new Intl.NumberFormat("pt-BR");

function plural(n: number, one: string, many: string) {
  return `${fmt.format(n)} ${n === 1 ? one : many}`;
}

export function resolveRubiContextualAction(facts: RubiContextualFacts): RubiContextualAction {
  const known = [
    facts.readyToSettleCount,
    facts.attentionCount,
    facts.pendingReviewCount,
    facts.pendingProposals
  ].some((v) => typeof v === "number");

  if (facts.loading || !known) {
    return {
      label: "Lendo a operação…",
      target: "aguardando",
      disabled: true,
      reason: "A Rubi está lendo o registro para apontar o próximo passo real."
    };
  }

  const proposals = facts.pendingProposals ?? 0;
  if (proposals > 0) {
    return {
      label: proposals === 1 ? "Ver a proposta aguardando você" : `Ver ${plural(proposals, "proposta", "propostas")} aguardando você`,
      target: "propostas",
      disabled: false,
      reason: "Há proposta da Rubi esperando decisão humana. Nada executa sem aprovação."
    };
  }

  const ready = facts.readyToSettleCount ?? 0;
  if (ready > 0) {
    return {
      label: `Confirmar ${plural(ready, "baixa pronta", "baixas prontas")}`,
      target: "conciliacao",
      disabled: false,
      reason: "Baixas prontas nos padrões, aguardando sua confirmação na mesa."
    };
  }

  const conference = facts.readyToConferenceCount ?? 0;
  if (conference > 0) {
    return {
      label: `Conferir ${plural(conference, "exato já liquidado", "exatos já liquidados")}`,
      target: "conciliacao",
      disabled: false,
      reason: "Matches exatos contra títulos já liquidados: conferência, sem nova baixa."
    };
  }

  const attention = facts.attentionCount ?? 0;
  if (attention > 0) {
    return {
      label: `Revisar ${plural(attention, "item", "itens")} na conciliação`,
      target: "conciliacao",
      disabled: false,
      reason: "Divergências ou itens sem identificação pedem revisão humana na mesa."
    };
  }

  const suggested = facts.suggestedCount ?? 0;
  if (suggested > 0) {
    return {
      label: `Ver ${plural(suggested, "sugestão", "sugestões")} da mesa`,
      target: "conciliacao",
      disabled: false,
      reason: "Sugestões de vínculo aguardando seu julgamento item a item."
    };
  }

  const pending = facts.pendingReviewCount ?? 0;
  if (pending > 0) {
    return {
      label: `Abrir a mesa · ${plural(pending, "pendente", "pendentes")}`,
      target: "conciliacao",
      disabled: false,
      reason: "Movimentações pendentes na mesa de conciliação."
    };
  }

  const proofs = facts.proofsPendingCount ?? 0;
  if (proofs > 0) {
    return {
      label: `Ver ${plural(proofs, "canhoto pendente", "canhotos pendentes")}`,
      target: "canhotos",
      disabled: false,
      reason: "Entregas aguardando comprovante."
    };
  }

  return {
    label: "Abrir a memória da Rubi",
    target: "memoria",
    disabled: false,
    reason: "Operação sem pendência agora: veja o que a Rubi observou, propôs e aprendeu."
  };
}

/** Conversa é porta secundária, nunca o botão principal genérico. */
export const RUBI_CONVERSATION_LABEL = "Perguntar à Rubi";
