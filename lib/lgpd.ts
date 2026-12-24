/**
 * Camada LGPD (Lei nº 13.709/2018) do RSBUILD OS.
 *
 * Fundação governada: inventário de dados pessoais por finalidade, base
 * legal, minimização, retenção, direitos do titular, consentimento,
 * incidentes e exportação/exclusão governadas. Nada aqui apaga dado real:
 * exclusão de registro financeiro sob obrigação legal é recusada com
 * motivo e vira anonimização/bloqueio avaliado por humano.
 */

export type LgpdLegalBasis =
  | "execucao_contrato"
  | "obrigacao_legal"
  | "legitimo_interesse"
  | "consentimento"
  | "exercicio_direitos";

export const LGPD_LEGAL_BASIS_LABELS: Record<LgpdLegalBasis, string> = {
  execucao_contrato: "Execução de contrato (art. 7º, V)",
  obrigacao_legal: "Obrigação legal ou regulatória (art. 7º, II)",
  legitimo_interesse: "Legítimo interesse (art. 7º, IX)",
  consentimento: "Consentimento (art. 7º, I)",
  exercicio_direitos: "Exercício regular de direitos (art. 7º, VI)",
};

export type LgpdInventoryItem = {
  key: string;
  category: string;
  examples: string;
  source: string;
  purpose: string;
  legalBasis: LgpdLegalBasis;
  /** Minimização: o que deliberadamente NÃO coletamos/usamos. */
  minimization: string;
  retentionDays: number | null;
  retentionRule: string;
  scope: "workspace" | "plataforma";
  sensitive: boolean;
};

/** Inventário/registro de tratamento (art. 37) — fonte única da camada. */
export const LGPD_INVENTORY: LgpdInventoryItem[] = [
  {
    key: "usuarios",
    category: "Usuários da plataforma",
    examples: "nome, e-mail, papel no workspace",
    source: "Cadastro e convites",
    purpose: "Autenticação, autorização por workspace e auditoria de acesso",
    legalBasis: "execucao_contrato",
    minimization: "Sem CPF, endereço ou dado sensível de usuário",
    retentionDays: null,
    retentionRule: "Enquanto durar o vínculo; auditoria preservada por obrigação de registro",
    scope: "workspace",
    sensitive: false,
  },
  {
    key: "contrapartes",
    category: "Contrapartes financeiras",
    examples: "nome/razão social, CPF/CNPJ quando consta no título ou extrato",
    source: "ERP da empresa (somente leitura) e extratos bancários importados",
    purpose: "Conciliação bancária e identificação do título correspondente",
    legalBasis: "execucao_contrato",
    minimization: "Documento usado só para casar título e movimento; exibição mascarável",
    retentionDays: 1825,
    retentionRule: "5 anos após o encerramento do exercício, por obrigação fiscal/contábil",
    scope: "workspace",
    sensitive: false,
  },
  {
    key: "movimentos",
    category: "Movimentações bancárias",
    examples: "data, valor, descrição do extrato, conta",
    source: "Extrato OFX importado manualmente pela empresa",
    purpose: "Conciliação, fechamento do ciclo e planilha de retorno ao ERP",
    legalBasis: "obrigacao_legal",
    minimization: "Sem saldo de outras contas nem dado fora do extrato importado",
    retentionDays: 1825,
    retentionRule: "5 anos por obrigação fiscal/contábil; depois, exclusão governada",
    scope: "workspace",
    sensitive: false,
  },
  {
    key: "documentos",
    category: "Documentos arquivados",
    examples: "OFX e arquivos de apoio por mês e banco",
    source: "Envio pela empresa na plataforma ou pelo canal autorizado",
    purpose: "Prova da origem do extrato e conferência",
    legalBasis: "obrigacao_legal",
    minimization: "Arquivo fora do padrão é recusado com orientação, não processado",
    retentionDays: 1825,
    retentionRule: "5 anos; exclusão somente governada e auditada",
    scope: "workspace",
    sensitive: false,
  },
  {
    key: "whatsapp",
    category: "Contato por mensagem",
    examples: "nome, telefone, escopos autorizados, opt-in",
    source: "Cadastro pela empresa, com consentimento do titular",
    purpose: "Leitura autorizada e envio de documento pelo canal",
    legalBasis: "consentimento",
    minimization: "Sem leitura de conversa fora do canal oficial; revogável a qualquer tempo",
    retentionDays: null,
    retentionRule: "Até revogação do consentimento; registro de opt-in preservado",
    scope: "workspace",
    sensitive: false,
  },
  {
    key: "auditoria",
    category: "Registros de auditoria",
    examples: "quem aprovou, quando, o quê; acessos negados; propostas",
    source: "Operação da plataforma",
    purpose: "Transparência, governança e exercício de direitos",
    legalBasis: "exercicio_direitos",
    minimization: "Metadado operacional; segredo e credencial nunca entram no registro",
    retentionDays: 1825,
    retentionRule: "5 anos; append-only, sem edição retroativa",
    scope: "workspace",
    sensitive: false,
  },
  {
    key: "credenciais",
    category: "Credenciais de integração",
    examples: "chaves de ERP e de inteligência por organização",
    source: "Cadastro pela empresa no cofre da plataforma",
    purpose: "Sincronização somente leitura e decisão assistida governada",
    legalBasis: "execucao_contrato",
    minimization: "Valor nunca exibido, nunca em registro, nunca compartilhado entre workspaces",
    retentionDays: null,
    retentionRule: "Até revogação pela empresa; rotação recomendada",
    scope: "workspace",
    sensitive: false,
  },
];

export const LGPD_RIGHTS = [
  "confirmacao_acesso",
  "correcao",
  "anonimizacao_bloqueio_eliminacao",
  "portabilidade",
  "eliminacao_consentimento",
  "informacao_compartilhamento",
  "revogacao_consentimento",
] as const;
export type LgpdRight = (typeof LGPD_RIGHTS)[number];

export const LGPD_RIGHT_LABELS: Record<LgpdRight, string> = {
  confirmacao_acesso: "Confirmação e acesso (art. 18, I e II)",
  correcao: "Correção de dado incompleto ou desatualizado (art. 18, III)",
  anonimizacao_bloqueio_eliminacao: "Anonimização, bloqueio ou eliminação (art. 18, IV)",
  portabilidade: "Portabilidade (art. 18, V)",
  eliminacao_consentimento: "Eliminação de dado tratado com consentimento (art. 18, VI)",
  informacao_compartilhamento: "Informação sobre compartilhamento (art. 18, VII)",
  revogacao_consentimento: "Revogação do consentimento (art. 18, IX)",
};

export type LgpdRequestStatus = "recebida" | "em_analise" | "atendida" | "recusada_fundamentada" | "cancelada";

/** Prazo de resposta ao titular: 15 dias (art. 19, §1º, formato completo). */
export const LGPD_RESPONSE_DAYS = 15;

export function lgpdRequestDueAt(receivedAt: Date): Date {
  return new Date(receivedAt.getTime() + LGPD_RESPONSE_DAYS * 86_400_000);
}

export function lgpdRequestOverdue(receivedAt: Date, status: LgpdRequestStatus, now = new Date()): boolean {
  if (status === "atendida" || status === "recusada_fundamentada" || status === "cancelada") return false;
  return now.getTime() > lgpdRequestDueAt(receivedAt).getTime();
}

const TRANSITIONS: Record<LgpdRequestStatus, LgpdRequestStatus[]> = {
  recebida: ["em_analise", "cancelada"],
  em_analise: ["atendida", "recusada_fundamentada", "cancelada"],
  atendida: [],
  recusada_fundamentada: [],
  cancelada: [],
};

export function canTransitionLgpdRequest(from: LgpdRequestStatus, to: LgpdRequestStatus): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Exportação/exclusão governadas: dado financeiro sob obrigação legal não
 * é apagado a pedido — a resposta fundamentada é bloqueio/anonimização
 * avaliados por humano. Consentimento revogado elimina o canal, não o
 * registro fiscal.
 */
export function decideLgpdErasure(input: {
  categoryKey: string;
  legalHold: boolean;
}): { action: "eliminar" | "anonimizar_ou_bloquear" | "recusar_fundamentado"; reason: string } {
  const item = LGPD_INVENTORY.find((i) => i.key === input.categoryKey);
  if (input.legalHold || item?.legalBasis === "obrigacao_legal") {
    return {
      action: "recusar_fundamentado",
      reason: "Registro sob obrigação legal/fiscal: eliminação recusada com fundamento (art. 16, I); avaliar anonimização ou bloqueio do acesso.",
    };
  }
  if (item?.legalBasis === "consentimento") {
    return { action: "eliminar", reason: "Dado tratado com consentimento: eliminar o canal e preservar só o registro do consentimento." };
  }
  return { action: "anonimizar_ou_bloquear", reason: "Avaliar anonimização ou bloqueio antes de eliminar, com aprovação humana registrada." };
}

/** Retenção vencida é sinal para revisão governada, nunca apagamento automático. */
export function retentionDue(item: LgpdInventoryItem, referenceAt: Date, now = new Date()): boolean {
  if (item.retentionDays === null) return false;
  return now.getTime() - referenceAt.getTime() > item.retentionDays * 86_400_000;
}

/** Máscaras de exibição (minimização na tela e em exportação). */
export function maskDocument(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (digits.length === 11) return `***.${digits.slice(3, 6)}.***-${digits.slice(9)}`;
  if (digits.length === 14) return `**.***.${digits.slice(5, 8)}/****-${digits.slice(12)}`;
  return value ? "***" : value;
}

export function maskEmail(value: string): string {
  const [user, domain] = value.split("@");
  if (!user || !domain) return "***";
  return `${user.slice(0, 1)}***@${domain}`;
}

export function maskPhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  return digits.length >= 4 ? `***${digits.slice(-4)}` : "***";
}

/**
 * Incidente de segurança (art. 48): comunicação à ANPD e ao titular em
 * prazo razoável — referência operacional de 3 dias úteis da ciência.
 */
export function incidentNotificationDueAt(detectedAt: Date): Date {
  const due = new Date(detectedAt);
  let added = 0;
  while (added < 3) {
    due.setDate(due.getDate() + 1);
    if (due.getDay() !== 0 && due.getDay() !== 6) added += 1;
  }
  return due;
}

export const LGPD_CONSENT_PURPOSES = ["whatsapp_leitura", "whatsapp_documentos", "auditoria_diaria", "comunicacoes_operacionais"] as const;
export type LgpdConsentPurpose = (typeof LGPD_CONSENT_PURPOSES)[number];

export function lgpdSummary() {
  return {
    categories: LGPD_INVENTORY.length,
    sensitiveCategories: LGPD_INVENTORY.filter((i) => i.sensitive).length,
    consentBased: LGPD_INVENTORY.filter((i) => i.legalBasis === "consentimento").map((i) => i.key),
    responseDays: LGPD_RESPONSE_DAYS,
    principle: "Privacidade por workspace: dado de uma empresa nunca aparece em outra; cliente vê só o próprio workspace.",
  };
}
