/**
 * Protocolo LGPD da Central da Rubi.
 *
 * Regras visíveis na governança, em linguagem simples para o cliente e
 * completa para a Rubi Central. A Decisão propõe a partir de fato
 * determinístico; humano aprova; aprovado não executa sozinho; toda
 * ação gera auditoria. Nenhuma regra apaga dado real automaticamente.
 */
import { LGPD_INVENTORY, type LgpdRequestStatus } from "./lgpd";

export type LgpdRule = {
  key: string;
  /** Texto que o cliente lê na Central. */
  clientText: string;
  /** Texto de governança da Rubi Central. */
  governanceText: string;
  trigger: string;
  proposal: string;
  requiresHumanApproval: boolean;
  auditEvent: string;
};

export const LGPD_PROTOCOL_RULES: LgpdRule[] = [
  {
    key: "isolamento_workspace",
    clientText: "Seus dados ficam só neste workspace e nunca aparecem em outra empresa.",
    governanceText: "Isolamento por workspace em todas as consultas; acesso cruzado é negado e auditado.",
    trigger: "Qualquer leitura de dado pessoal",
    proposal: "Nenhuma: regra determinística, sem proposta",
    requiresHumanApproval: false,
    auditEvent: "access.denied",
  },
  {
    key: "minimizacao_exibicao",
    clientText: "Documento, e-mail e telefone aparecem mascarados quando não precisam estar inteiros.",
    governanceText: "Minimização na exibição e na exportação: máscara por padrão, valor completo só com finalidade e papel.",
    trigger: "Exibição ou exportação com dado pessoal",
    proposal: "Decisão propõe mascarar quando a finalidade não exige o valor completo",
    requiresHumanApproval: false,
    auditEvent: "lgpd.viewed",
  },
  {
    key: "direito_titular_prazo",
    clientText: "Pedido sobre seus dados é respondido em até 15 dias, com registro do andamento.",
    governanceText: "Solicitação do titular com prazo de 15 dias; atraso vira alerta na governança e proposta de priorização.",
    trigger: "Solicitação recebida ou prazo próximo do vencimento",
    proposal: "Decisão propõe priorizar e preparar a resposta; humano aprova o conteúdo",
    requiresHumanApproval: true,
    auditEvent: "lgpd.request_received",
  },
  {
    key: "eliminacao_governada",
    clientText: "Nada é apagado sozinho: pedido de eliminação é analisado e respondido com fundamento.",
    governanceText: "Eliminação nunca automática. Obrigação legal/fiscal recusa fundamentada; consentimento elimina o canal; demais casos, anonimização ou bloqueio avaliados por humano.",
    trigger: "Pedido de eliminação ou retenção vencida",
    proposal: "Decisão propõe eliminar, anonimizar, bloquear ou recusar com fundamento",
    requiresHumanApproval: true,
    auditEvent: "lgpd.request_status",
  },
  {
    key: "consentimento_revogavel",
    clientText: "Autorização de contato pode ser revogada a qualquer tempo e vale a partir da revogação.",
    governanceText: "Consentimento por finalidade, com registro de concessão e revogação; canal revogado para de operar.",
    trigger: "Concessão ou revogação de consentimento",
    proposal: "Decisão propõe suspender o canal revogado; humano confirma",
    requiresHumanApproval: true,
    auditEvent: "lgpd.consent_revoked",
  },
  {
    key: "incidente_comunicacao",
    clientText: "Incidente de segurança é registrado e comunicado no prazo, com andamento visível.",
    governanceText: "Incidente registrado na ciência, comunicação à ANPD e ao titular em até 3 dias úteis, com responsável e evidência.",
    trigger: "Incidente detectado",
    proposal: "Decisão propõe plano de comunicação e contenção; humano aprova antes de comunicar",
    requiresHumanApproval: true,
    auditEvent: "lgpd.incident_registered",
  },
  {
    key: "retencao_revisao",
    clientText: "Dado antigo é revisado no prazo de guarda; revisão não é apagamento automático.",
    governanceText: "Retenção vencida gera proposta de revisão governada por categoria, nunca exclusão em lote silenciosa.",
    trigger: "Categoria além do prazo de retenção",
    proposal: "Decisão propõe manter por fundamento, anonimizar ou eliminar governado",
    requiresHumanApproval: true,
    auditEvent: "lgpd.retention_review",
  },
  {
    key: "acesso_auditado",
    clientText: "Quem acessa dado pessoal fica registrado; você pode pedir esse histórico.",
    governanceText: "Acesso a dado pessoal e a esta camada gera auditoria por workspace, consultável na governança.",
    trigger: "Leitura da camada LGPD ou exportação com dado pessoal",
    proposal: "Nenhuma: registro determinístico",
    requiresHumanApproval: false,
    auditEvent: "lgpd.viewed",
  },
  {
    key: "dpo_contato",
    clientText: "Há um encarregado de privacidade (DPO) como canal oficial para pedidos e dúvidas.",
    governanceText: "DPO e controlador configurados por workspace; ausência de DPO é gap apontado na governança.",
    trigger: "Workspace sem DPO configurado",
    proposal: "Decisão propõe configurar controlador e DPO; humano cadastra",
    requiresHumanApproval: true,
    auditEvent: "lgpd.settings_updated",
  },
];

export type LgpdGap = { key: string; clientText: string; governanceText: string; proposal: string };

/** Gaps determinísticos que a Decisão transforma em proposta. */
export function lgpdGaps(input: {
  dpoConfigured: boolean;
  overdueRequests: number;
  openIncidents: number;
  retentionDueCategories?: string[];
}): LgpdGap[] {
  const gaps: LgpdGap[] = [];
  if (!input.dpoConfigured) gaps.push({
    key: "dpo_ausente",
    clientText: "Encarregado de privacidade ainda não configurado neste workspace.",
    governanceText: "DPO ausente: configurar controlador e contato do encarregado.",
    proposal: "Configurar controlador e DPO do workspace",
  });
  if (input.overdueRequests > 0) gaps.push({
    key: "titular_atrasado",
    clientText: `${input.overdueRequests} pedido(s) sobre dados pessoais fora do prazo de resposta.`,
    governanceText: "Solicitação do titular vencida (15 dias): priorizar resposta fundamentada.",
    proposal: "Priorizar e responder solicitações vencidas",
  });
  if (input.openIncidents > 0) gaps.push({
    key: "incidente_aberto",
    clientText: `${input.openIncidents} incidente(s) de segurança em andamento.`,
    governanceText: "Incidente aberto: cumprir comunicação em 3 dias úteis e registrar evidência.",
    proposal: "Comunicar e encerrar incidentes abertos",
  });
  for (const category of input.retentionDueCategories ?? []) {
    const item = LGPD_INVENTORY.find((i) => i.key === category);
    gaps.push({
      key: `retencao_${category}`,
      clientText: `Dados de ${item?.category ?? category} passaram do prazo de guarda e aguardam revisão.`,
      governanceText: `Retenção vencida em ${category}: revisão governada, sem apagamento automático.`,
      proposal: `Revisar retenção de ${item?.category ?? category}`,
    });
  }
  return gaps;
}

/** Proposta da Decisão a partir do gap: humano aprova, nada executa sozinho. */
export function lgpdProposalFromGap(gap: LgpdGap) {
  return {
    title: `Privacidade: ${gap.proposal}`,
    actionType: "lgpd_review",
    executes: false as const,
    requiresHumanApproval: true as const,
    auditEvent: "lgpd.proposal_created",
    clientText: gap.clientText,
  };
}

export function lgpdProtocolSummary() {
  return {
    rules: LGPD_PROTOCOL_RULES.length,
    humanApproved: LGPD_PROTOCOL_RULES.filter((r) => r.requiresHumanApproval).length,
    principle: "Decisão propõe a partir do fato, humano aprova, auditoria registra; cliente lê linguagem simples e só o próprio workspace.",
  };
}

/**
 * Versão universal: núcleo igual para todo workspace do RSBUILD OS +
 * personalização declarada por workspace. Personalização nunca afrouxa
 * o núcleo: prazo maior que o legal ou retenção abaixo da obrigação
 * são recusados na validação.
 */
export type LgpdWorkspacePersonalization = {
  controllerName?: string | null;
  dpoName?: string | null;
  dpoEmail?: string | null;
  privacyNoticeVersion?: string;
  responseDays?: number;
  retentionDaysByCategory?: Record<string, number>;
  extraPurposes?: string[];
};

export const LGPD_UNIVERSAL_CORE = {
  version: "v1",
  responseDaysMax: 15,
  incidentNotificationBusinessDays: 3,
  financialRetentionDaysMin: 1825,
  automaticErasure: false,
  crossWorkspaceAccess: false,
  humanApprovalForErasure: true,
  auditEveryAccess: true,
} as const;

export function resolveLgpdProtocol(personalization: LgpdWorkspacePersonalization = {}) {
  const errors: string[] = [];
  const responseDays = personalization.responseDays ?? LGPD_UNIVERSAL_CORE.responseDaysMax;
  if (responseDays > LGPD_UNIVERSAL_CORE.responseDaysMax || responseDays < 1) {
    errors.push("Prazo de resposta não pode passar do máximo legal de 15 dias.");
  }
  for (const [category, days] of Object.entries(personalization.retentionDaysByCategory ?? {})) {
    const item = LGPD_INVENTORY.find((i) => i.key === category);
    if (!item) errors.push(`Categoria desconhecida na personalização: ${category}.`);
    else if (item.legalBasis === "obrigacao_legal" && days < LGPD_UNIVERSAL_CORE.financialRetentionDaysMin) {
      errors.push(`Retenção de ${category} abaixo da obrigação legal mínima.`);
    }
  }
  if (personalization.dpoEmail && !personalization.dpoEmail.includes("@")) {
    errors.push("E-mail do DPO inválido.");
  }
  return {
    valid: errors.length === 0,
    errors,
    core: LGPD_UNIVERSAL_CORE,
    rules: LGPD_PROTOCOL_RULES,
    workspace: {
      controllerName: personalization.controllerName ?? null,
      dpoName: personalization.dpoName ?? null,
      dpoEmail: personalization.dpoEmail ?? null,
      dpoConfigured: Boolean(personalization.dpoEmail),
      privacyNoticeVersion: personalization.privacyNoticeVersion ?? "v1",
      responseDays: Math.min(responseDays, LGPD_UNIVERSAL_CORE.responseDaysMax),
      retentionDaysByCategory: personalization.retentionDaysByCategory ?? {},
      extraPurposes: personalization.extraPurposes ?? [],
    },
  };
}
