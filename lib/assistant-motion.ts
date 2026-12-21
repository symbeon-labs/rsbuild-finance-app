/**
 * Estados de movimento da Rubi.
 * A prioridade segue o comportamento já existente do botão:
 * chegada, painel de avisos, menu, atenção e, por último, hover ou foco.
 */
export const ASSISTANT_STATES = [
  "idle",
  "happy",
  "confident",
  "thinking",
  "analyzing",
  "writing",
  "surprised",
  "attention",
  "uncertain",
  "understanding",
  "executing",
  "warning",
  "error",
  "offline",
  "sleeping",
  "listening",
  "speaking",
  "processing"
] as const;

export type AssistantState = (typeof ASSISTANT_STATES)[number];

export const ASSISTANT_STATE_LABELS: Record<AssistantState, string> = {
  idle: "Repouso",
  happy: "Alegre",
  confident: "Confiante",
  thinking: "Pensando",
  analyzing: "Analisando",
  writing: "Escrevendo",
  surprised: "Surpresa",
  attention: "Atenção",
  uncertain: "Dúvida",
  understanding: "Entendendo",
  executing: "Executando",
  warning: "Aviso",
  error: "Erro",
  offline: "Indisponível",
  sleeping: "Em pausa",
  listening: "Ouvindo",
  speaking: "Falando",
  processing: "Processando"
};

export interface AssistantPresence {
  isFirstVisit: boolean;
  isNotificationsOpen: boolean;
  isMenuOpen: boolean;
  hasAttention: boolean;
  isEngaged: boolean;
}

export function resolveAssistantState(presence: AssistantPresence): AssistantState {
  if (presence.isFirstVisit) return "surprised";
  if (presence.isNotificationsOpen) return "listening";
  if (presence.isMenuOpen) return "happy";
  if (presence.hasAttention) return "attention";
  if (presence.isEngaged) return "confident";
  return "idle";
}

export function assistantAccessibleName(unreadCount: number): string {
  if (unreadCount <= 0) return "Rubi, assistente RSBUILD";
  const avisos = unreadCount === 1 ? "aviso não lido" : "avisos não lidos";
  return `Rubi, assistente RSBUILD, ${unreadCount} ${avisos}`;
}

/**
 * Uma Rubi só: na Central (section "workspace") a presença é o núcleo
 * central, então o botão flutuante recolhe; fora dela ele volta ao canto.
 * Painel/canal aberto mantém o flutuante visível para não quebrar o fluxo.
 */
export function isRubiDockedInCentral(input: {
  currentSection: string;
  isMenuOpen?: boolean;
  isNotificationsOpen?: boolean;
  isChannelOpen?: boolean;
  isGuidesModalOpen?: boolean;
}): boolean {
  if (input.currentSection !== "workspace") return false;
  return !(input.isMenuOpen || input.isNotificationsOpen || input.isChannelOpen || input.isGuidesModalOpen);
}
