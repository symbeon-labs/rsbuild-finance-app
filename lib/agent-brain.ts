/**
 * Cérebro operacional dos agentes — estado honesto, para TODOS os agentes.
 *
 * A aba de agentes do RSBUILD é o plano de controle: cada agente registrado
 * mostra provedor (chave no cofre da organização), grant, consumo contra o
 * teto, propostas aguardando humano, memória de decisões e último evento.
 * Nada aqui inventa estado: sem chave verificada, o agente está "aguardando
 * chave"; sem grant ativo, "sem concessão"; aprovado nunca vira "executado".
 */

export interface BrainCredential {
  organizationId: string;
  agentSlug: string;
  provider: string;
  model: string;
  status: string;
}

export interface BrainGrant {
  agentId: string;
  organizationId: string;
  status: string;
  capabilities: string[];
  dailyTokenBudget: number | null;
  expiresAt: string | null;
  accessMode: string | null;
  entitledEnvironments: string[] | null;
}

export type AgentBrainState =
  | "operando"
  | "aguardando_chave"
  | "chave_com_erro"
  | "sem_concessao"
  | "suspenso"
  | "aposentado"
  | "grant_expirado";

export const AGENT_BRAIN_STATE_LABEL: Record<AgentBrainState, string> = {
  operando: "Operando (propõe, humano aprova)",
  aguardando_chave: "Aguardando chave no painel",
  chave_com_erro: "Chave com erro — conferir no painel",
  sem_concessao: "Sem concessão ativa",
  suspenso: "Suspenso",
  aposentado: "Aposentado",
  grant_expirado: "Concessão expirada"
};

/**
 * Estado honesto de um agente numa organização.
 * `credentialSlug` permite camadas próprias (ex.: rubi-jev é o decisor da
 * Rubi, com chave separada da conversa) sem tratar nenhum agente como especial
 * no desenho: todo agente pode ter camadas com slug próprio.
 */
export function deriveAgentBrainState(input: {
  agentStatus: string;
  grant: BrainGrant | null;
  credential: BrainCredential | null;
  now?: Date;
}): AgentBrainState {
  if (input.agentStatus === "retired") return "aposentado";
  if (input.agentStatus !== "active") return "suspenso";
  if (!input.grant || input.grant.status !== "active") return "sem_concessao";
  if (input.grant.expiresAt) {
    const expires = new Date(input.grant.expiresAt).getTime();
    if (Number.isFinite(expires) && expires <= (input.now ?? new Date()).getTime()) {
      return "grant_expirado";
    }
  }
  if (!input.credential) return "aguardando_chave";
  if (input.credential.status !== "verified") return "chave_com_erro";
  return "operando";
}

/** Consumo do dia contra o teto do grant; sem teto, só o consumo. */
export function consumptionRatio(usedToday: number, dailyTokenBudget: number | null): number | null {
  if (!dailyTokenBudget || dailyTokenBudget <= 0) return null;
  return Math.min(1, Math.max(0, usedToday / dailyTokenBudget));
}
