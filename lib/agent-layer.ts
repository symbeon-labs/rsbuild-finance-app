import { assessAgentGrant } from "./agent-grant-policy";
/**
 * Camada IA & Agentes — derivação honesta de estado para a Central de
 * Neurônios (Rubi mãe, filhos por workspace, inteligências por função).
 *
 * Nada aqui inventa estado: cada rótulo nasce de dado real (atribuição,
 * credencial verificada, concessão, proposta, último despertar). Sem dado,
 * o estado diz isso. Aprovado nunca vira executado; catálogo sem atribuição
 * nunca vira executável; filho sem ligação nunca finge ativo.
 */

export type MotherPresence = "acordada" | "dormindo" | "sem_registro";

/** Heartbeat programado 1x ao dia: além de 26h sem despertar, está dormindo. */
export const MOTHER_AWAKE_WINDOW_MS = 26 * 60 * 60 * 1000;

export function deriveMotherPresence(input: {
  lastWakeAt: string | null | undefined;
  now?: Date;
}): MotherPresence {
  if (!input.lastWakeAt) return "sem_registro";
  const last = new Date(input.lastWakeAt).getTime();
  if (!Number.isFinite(last)) return "sem_registro";
  const now = (input.now ?? new Date()).getTime();
  return now - last <= MOTHER_AWAKE_WINDOW_MS ? "acordada" : "dormindo";
}

export const MOTHER_PRESENCE_LABEL: Record<MotherPresence, string> = {
  acordada: "Rubi Central ativa",
  dormindo: "Rubi Central em repouso",
  sem_registro: "Rubi Central ainda sem despertar registrado"
};

/** Primário da Central conforme o estado real; os dois reusam o mesmo fluxo. */
export function motherPrimaryLabel(presence: MotherPresence, busy: boolean): string {
  if (busy) return presence === "acordada" ? "Consultando…" : "Acordando…";
  return presence === "acordada" ? "Consultar decisão" : "Despertar";
}

export type IntelligenceFunctionStatus =
  | "executavel_via_proposta"
  | "atribuida_sem_verificacao"
  | "nao_atribuida"
  | "sem_leitura";

export const INTELLIGENCE_FUNCTION_STATUS_LABEL: Record<IntelligenceFunctionStatus, string> = {
  executavel_via_proposta: "Atribuída e verificada · executa via proposta governada",
  atribuida_sem_verificacao: "Atribuída · aguardando verificação da credencial",
  nao_atribuida: "Ainda não atribuída",
  sem_leitura: "Sem leitura agora"
};

/**
 * Status de uma função (Decisão/Conversa) na mãe: só é executável quando há
 * atribuição ativa E credencial verificada — e mesmo assim executa via
 * proposta governada, nunca direto.
 */
export function deriveIntelligenceFunctionStatus(input: {
  assigned: boolean | null;
  credentialVerified: boolean;
}): IntelligenceFunctionStatus {
  if (input.assigned === null) return "sem_leitura";
  if (!input.assigned) return "nao_atribuida";
  return input.credentialVerified ? "executavel_via_proposta" : "atribuida_sem_verificacao";
}

export type CatalogStatus =
  | "desativado"
  | "atribuido_verificado"
  | "atribuido_sem_verificacao"
  | "so_catalogo";

export const CATALOG_STATUS_LABEL: Record<CatalogStatus, string> = {
  desativado: "Desativado",
  atribuido_verificado: "Atribuído e verificado · executa via proposta governada",
  atribuido_sem_verificacao: "Atribuído · aguardando verificação da credencial",
  so_catalogo: "Só catálogo · não executável"
};

/**
 * Status honesto no catálogo (Configuração RSBUILD): registrado + atribuído +
 * credencial verificada NÃO é "não executável". Só catálogo (sem atribuição
 * ativa), sim.
 */
export function deriveCatalogStatus(input: {
  status: string;
  hasActiveAssignment: boolean;
  hasVerifiedCredential: boolean;
}): CatalogStatus {
  if (input.status === "disabled") return "desativado";
  if (!input.hasActiveAssignment) return "so_catalogo";
  return input.hasVerifiedCredential ? "atribuido_verificado" : "atribuido_sem_verificacao";
}

const CAPABILITY_LABEL: Record<string, string> = {
  generate_executive_memo: "Gerar memorando executivo",
  listar_lancamentos_sem_classificacao: "Listar lançamentos sem classificação",
  sugerir_classificacao_lancamentos: "Sugerir classificação de lançamentos",
  checar_importacao_ofx: "Conferir importação de extrato",
  reconcile_bank_statement: "Conciliar extrato bancário",
  build_batch_settlement: "Montar lote de baixa (proposta)",
  evaluate_protest_risk: "Avaliar risco de protesto",
  gerar_lista_cobranca_documentos: "Gerar lista de cobrança de documentos",
  parse_whatsapp_order: "Ler pedido recebido por mensagem",
  compute_fleet_cubage: "Calcular cubagem da frota",
  audit_sefaz_nfe_key: "Auditar chave de NF-e",
  ler_acessos_auditoria: "Ler acessos e auditoria"
};

/** Capacidade em linguagem funcional; a chave crua fica no detalhe recolhido. */
export function capabilityLabel(key: string): string {
  const known = CAPABILITY_LABEL[key];
  if (known) return known;
  const human = key.replace(/[._]+/g, " ").trim();
  return human ? human.charAt(0).toUpperCase() + human.slice(1) : key;
}

export const ENVIRONMENT_LABEL: Record<string, string> = {
  production: "Operacional",
  qa: "QA",
  sandbox: "Sandbox"
};

export function environmentLabel(environment: string | null | undefined): string {
  if (!environment) return "Ambiente não informado";
  return ENVIRONMENT_LABEL[environment] ?? environment;
}

export const ACCESS_MODE_LABEL: Record<string, string> = {
  internal: "Interno",
  beta: "Beta",
  contractual: "Contratual"
};

export function accessModeLabel(mode: string | null | undefined): string | null {
  if (!mode) return null;
  return ACCESS_MODE_LABEL[mode] ?? mode;
}

const AUDIT_EVENT_LABEL: Record<string, string> = {
  "rubi.mother.wake": "Rubi Central despertou e observou",
  "rubi.mother.grant.configured": "Concessão da Rubi Central configurada",
  "rubi.llm.usage": "Conversa usada",
  "rubi.tool.requested": "Ação solicitada",
  "rubi.tool.proposed": "Proposta criada",
  "rubi.tool.approved": "Proposta aprovada (não executada)",
  "rubi.tool.rejected": "Proposta rejeitada",
  "rubi.tool.confirmed": "Ação confirmada pelo operador",
  "rubi.tool.executed": "Ação executada",
  "rubi.tool.failed": "Ação falhou",
  "rubi.tool.read": "Leitura realizada"
};

export function auditEventLabel(eventType: string): string {
  const known = AUDIT_EVENT_LABEL[eventType];
  if (known) return known;
  const human = eventType.replace(/[._]+/g, " ").trim();
  return human ? human.charAt(0).toUpperCase() + human.slice(1) : eventType;
}

export interface LayerOrganization {
  id: string;
  slug: string;
  displayName: string;
  environment: string | null;
}

export interface LayerGrant {
  agentId: string;
  organizationId: string;
  status: string;
  expiresAt?: string | null;
  dailyTokenBudget?: number | null;
}

export interface LayerProposal {
  id: string;
  organizationId: string;
  title: string;
  status: string;
  requestedAt: string;
}

export interface LayerCredential {
  organizationId: string;
  status: string;
}

export type ChildState = "operando" | "aguardando_ligacao" | "suspenso" | "sem_concessao";

export const CHILD_STATE_LABEL: Record<ChildState, string> = {
  operando: "Operando (propõe, humano aprova)",
  aguardando_ligacao: "Aguardando ligação — ainda não ativo",
  suspenso: "Suspenso",
  sem_concessao: "Sem concessão — ainda não ativo"
};

export interface ChildWorkspace {
  organization: LayerOrganization;
  state: ChildState;
  /** QA do Mundo do Sabor ainda não ligado é o próximo da fila, nunca ativo. */
  nextToConnect: boolean;
  pendingProposals: number;
  lastProposal: LayerProposal | null;
  promotionGate: string;
}

function promotionGate(environment: string | null): string {
  if (environment === "qa") return "Gate: homologar em QA → promover ao operacional";
  if (environment === "sandbox") return "Gate: validar em sandbox → QA → operacional";
  if (environment === "production") return "Operacional: só recebe o que homologou em QA";
  return "Gate: QA antes do operacional";
}

/**
 * Filhos por workspace: toda organização que não é a mãe (RSBUILD) é um
 * filho potencial. Estado nasce de concessão operacional (validade futura + teto diário) + credencial
 * verificada na própria organização — sem isso, não está ativo.
 */
export function deriveChildren(input: {
  organizations: LayerOrganization[];
  grants: LayerGrant[];
  proposals: LayerProposal[];
  credentials: LayerCredential[];
  now?: Date;
}): ChildWorkspace[] {
  const now = (input.now ?? new Date()).getTime();
  const envOrder: Record<string, number> = { qa: 0, production: 1, sandbox: 2 };
  return input.organizations
    .filter((org) => org.slug !== "rsbuild")
    .map((organization) => {
      const orgGrants = input.grants.filter((g) => g.organizationId === organization.id);
      const activeGrant = orgGrants.some((g) => assessAgentGrant(g, new Date(now)).operational);
      const suspended = !activeGrant && orgGrants.some((g) => g.status === "suspended");
      const verified = input.credentials.some(
        (c) => c.organizationId === organization.id && c.status === "verified"
      );
      const state: ChildState = activeGrant
        ? verified
          ? "operando"
          : "aguardando_ligacao"
        : suspended
          ? "suspenso"
          : orgGrants.length > 0
            ? "aguardando_ligacao"
            : "sem_concessao";
      const orgProposals = input.proposals
        .filter((p) => p.organizationId === organization.id)
        .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
      const isMundoDoSaborQa =
        organization.environment === "qa" &&
        organization.slug.replace(/[-_]/g, "").includes("mundosabor");
      return {
        organization,
        state,
        nextToConnect: isMundoDoSaborQa && state !== "operando",
        pendingProposals: orgProposals.filter((p) => p.status === "pending").length,
        lastProposal: orgProposals[0] ?? null,
        promotionGate: promotionGate(organization.environment)
      };
    })
    .sort(
      (a, b) =>
        Number(b.nextToConnect) - Number(a.nextToConnect) ||
        (envOrder[a.organization.environment ?? ""] ?? 3) -
          (envOrder[b.organization.environment ?? ""] ?? 3) ||
        a.organization.displayName.localeCompare(b.organization.displayName, "pt-BR")
    );
}

/** Origem curta da proposta, em linguagem funcional. */
export function proposalOriginLabel(input: {
  payload?: Record<string, unknown> | null;
  agentName?: string | null;
}): string {
  if (input.payload?.source === "decisao") return "Decisão da Rubi Central";
  if (input.payload?.source === "escalacao") return "Workspace · escalação para a Rubi Central";
  return input.agentName ? `${input.agentName} · proposta` : "Proposta registrada";
}

const PROPOSAL_NEXT_STEP: Record<string, string> = {
  revisar_propostas_pendentes: "Próximo passo: revisar a fila de propostas",
  revisar_concessoes: "Próximo passo: revisar as concessões",
  completar_credenciais: "Próximo passo: completar credenciais na Configuração RSBUILD",
  aguardar: "Próximo passo: aguardar a próxima revisão"
};

/** Próximo passo visível na fila; aprovado continua ≠ executado. */
export function proposalNextStepLabel(input: {
  status: string;
  payload?: Record<string, unknown> | null;
}): string {
  if (input.status === "approved") return "Aprovado ≠ executado — abrir a seção alvo e agir";
  if (input.status === "rejected") return "Rejeitada e registrada — nada a executar";
  if (input.status === "executed") return "Executada e registrada";
  if (input.status === "expired") return "Expirada — aguardar nova proposta";
  const action = typeof input.payload?.action === "string" ? input.payload.action : "";
  return PROPOSAL_NEXT_STEP[action] ?? "Próximo passo: decidir aprovar ou rejeitar";
}

/** Seção alvo ao aprovar (preserva o comportamento existente). */
export function proposalTargetSection(input: {
  payload?: Record<string, unknown> | null;
}): string | null {
  const action = typeof input.payload?.action === "string" ? input.payload.action : "";
  const targets: Record<string, string> = {
    revisar_propostas_pendentes: "agents-proposals",
    revisar_concessoes: "agents-grants",
    completar_credenciais: "agents-configuration",
    aguardar: "agents-brain"
  };
  return targets[action] ?? null;
}
