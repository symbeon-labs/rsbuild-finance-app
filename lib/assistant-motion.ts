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

/**
 * Expressões canônicas da Rubi — a régua única de leitura em qualquer
 * superfície (botão, Central e menu). Cada uma nasce de um estado real
 * da operação; nenhuma finge execução nem aprovação.
 */
export const RUBI_EXPRESSIONS = [
  "observando",
  "pensando",
  "propondo",
  "aguardando",
  "concluido",
  "alerta",
  "erro",
  "aprendendo",
  "sincronizando"
] as const;

/**
 * Biblioteca adaptada do NÚKO (rig paramétrico de olhos) para a Rubi:
 * só a pose dos olhos migra — pálpebra, assimetria, olhar, brilho e
 * glifo de olho. Boca, sobrancelha, emoji e overlays do NÚKO ficam fora;
 * a silhueta e os olhos ovais originais da Rubi são a identidade.
 */
export const RUBI_EXPRESSION_NUKO_SOURCE: Record<RubiExpression, string> = {
  observando: "neutro + curioso",
  pensando: "pensando + pensativo",
  propondo: "determinado + aprovacao",
  aguardando: "aprovacao + cansado",
  concluido: "feliz + sucesso",
  alerta: "surpresa + suspeito",
  erro: "erro + careta",
  aprendendo: "aprendendo",
  sincronizando: "computando"
};

export type RubiExpression = (typeof RUBI_EXPRESSIONS)[number];

export const RUBI_EXPRESSION_LABELS: Record<RubiExpression, string> = {
  observando: "Observando a operação",
  pensando: "Pensando",
  propondo: "Propondo próximo passo",
  aguardando: "Aguardando sua aprovação",
  concluido: "Concluído",
  alerta: "Alerta",
  erro: "Erro",
  aprendendo: "Aprendendo o que mudou",
  sincronizando: "Sincronizando alterações"
};

/** Estado legado do sprite que acompanha cada expressão canônica. */
export const RUBI_EXPRESSION_SPRITE_STATE: Record<RubiExpression, AssistantState> = {
  observando: "idle",
  pensando: "thinking",
  propondo: "confident",
  aguardando: "attention",
  concluido: "happy",
  alerta: "warning",
  erro: "error",
  aprendendo: "analyzing",
  sincronizando: "processing"
};

export interface AssistantPresence {
  isFirstVisit: boolean;
  isNotificationsOpen: boolean;
  isMenuOpen: boolean;
  hasAttention: boolean;
  isEngaged: boolean;
  hasUrgentNotice?: boolean;
  isChannelOpen?: boolean;
  isLearning?: boolean;
  isSyncing?: boolean;
}

export function resolveAssistantState(presence: AssistantPresence): AssistantState {
  return RUBI_EXPRESSION_SPRITE_STATE[resolveRubiExpression(presence)];
}

/**
 * Prioridade honesta: alerta urgente > avisos aguardando leitura >
 * canal pensando > menu propondo ações > atenção > observando.
 */
export function resolveRubiExpression(presence: AssistantPresence): RubiExpression {
  if (presence.hasUrgentNotice) return "alerta";
  if (presence.isSyncing) return "sincronizando";
  if (presence.isLearning) return "aprendendo";
  if (presence.isNotificationsOpen) return "aguardando";
  if (presence.isChannelOpen) return "pensando";
  if (presence.isMenuOpen) return "propondo";
  if (presence.hasAttention) return "alerta";
  if (presence.isEngaged) return "propondo";
  return "observando";
}

export function assistantAccessibleName(unreadCount: number): string {
  if (unreadCount <= 0) return "Rubi, assistente RSBUILD";
  const avisos = unreadCount === 1 ? "aviso não lido" : "avisos não lidos";
  return `Rubi, assistente RSBUILD, ${unreadCount} ${avisos}`;
}

/**
 * Uma Rubi só: nos palcos onde ela já está presente em tamanho real —
 * Central ("workspace") e Central de Neurônios ("agentes") — o botão
 * flutuante recolhe e some; fora deles ele volta ao canto. A Torre de
 * Controle não é palco dela: centro é instrumento/núcleo cerebral, então
 * o botão volta lá.
 * Nunca as duas ao mesmo tempo, nem com painel aberto: ao entrar no
 * palco os painéis do botão fecham (ver AIPetButton) e a conversa
 * continua pelo próprio palco.
 */
export const RUBI_STAGE_SECTIONS = ["workspace", "agentes"] as const;

export function isRubiOnStage(currentSection: string): boolean {
  return (RUBI_STAGE_SECTIONS as readonly string[]).includes(currentSection);
}

export function isRubiDockedInCentral(input: {
  currentSection: string;
  isMenuOpen?: boolean;
  isNotificationsOpen?: boolean;
  isChannelOpen?: boolean;
  isGuidesModalOpen?: boolean;
}): boolean {
  return isRubiOnStage(input.currentSection);
}
