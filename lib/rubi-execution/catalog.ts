import type { MemberRole } from "../permissions";
import { MONTH_PATTERN, UUID_PATTERN } from "./fingerprint";
import type { ObjectSchema } from "./schema";

export type RubiToolRisk = "read" | "write";

export interface RubiToolDefinition {
  name: string;
  skillId: string;
  capability: string;
  risk: RubiToolRisk;
  description: string;
  schema: ObjectSchema;
  approvalRoles: MemberRole[];
  /** Conciliação/baixa em lote fica com owner e admin. Operator não confirma. */
  blocksOperator: boolean;
  status: "implementada" | "pendente";
}

const monthField = { type: "string" as const, pattern: MONTH_PATTERN, minLength: 7, maxLength: 7 };
const limitField = { type: "integer" as const, minimum: 1, maximum: 20 };

export const RUBI_AGENT_SLUG = "rubi";
export const RUBI_CAPABILITIES = [
  "generate_executive_memo",
  "listar_lancamentos_sem_classificacao",
  "sugerir_classificacao_lancamentos",
  "checar_importacao_ofx",
  "reconcile_bank_statement",
  "build_batch_settlement",
  "evaluate_protest_risk",
  "gerar_lista_cobranca_documentos",
  "parse_whatsapp_order",
  "compute_fleet_cubage",
  "audit_sefaz_nfe_key",
  "ler_acessos_auditoria"
] as const;

export const RUBI_TOOLS: RubiToolDefinition[] = [
  {
    name: "resumo_pendencias_ciclo",
    skillId: "skill-torre-briefing",
    capability: "generate_executive_memo",
    risk: "read",
    description: "Resume contagens de pendências do ciclo mensal: lançamentos, documentos e propostas. Não devolve descrições nem valores.",
    schema: { type: "object", properties: { month: monthField }, required: ["month"], additionalProperties: false },
    approvalRoles: [],
    blocksOperator: false,
    status: "implementada"
  },
  {
    name: "listar_lancamentos_sem_classificacao",
    skillId: "skill-dre-review",
    capability: "listar_lancamentos_sem_classificacao",
    risk: "read",
    description: "Conta lançamentos do mês ainda sem classificação DRE segura. Devolve apenas a contagem.",
    schema: { type: "object", properties: { month: monthField, limit: limitField }, required: ["month"], additionalProperties: false },
    approvalRoles: [],
    blocksOperator: false,
    status: "implementada"
  },
  {
    name: "sugerir_classificacao_lancamentos",
    skillId: "skill-dre-review",
    capability: "sugerir_classificacao_lancamentos",
    risk: "write",
    description: "Monta uma proposta para gravar classificações DRE já sugeridas pelo motor determinístico. Não grava sem confirmação humana.",
    schema: { type: "object", properties: { month: monthField, limit: limitField }, required: ["month"], additionalProperties: false },
    approvalRoles: ["owner", "admin", "operator"],
    blocksOperator: false,
    status: "implementada"
  },
  {
    name: "checar_importacao_ofx",
    skillId: "skill-ofx-intake",
    capability: "checar_importacao_ofx",
    risk: "read",
    description: "Conta chaves de deduplicação repetidas nos lançamentos do mês. Não altera a importação.",
    schema: { type: "object", properties: { month: monthField }, required: ["month"], additionalProperties: false },
    approvalRoles: [],
    blocksOperator: false,
    status: "implementada"
  },
  {
    name: "status_conciliacao",
    skillId: "skill-reconciliation-match",
    capability: "reconcile_bank_statement",
    risk: "read",
    description: "Informa quantos lançamentos do mês estão pendentes, conciliados ou ignorados.",
    schema: { type: "object", properties: { month: monthField }, required: ["month"], additionalProperties: false },
    approvalRoles: [],
    blocksOperator: false,
    status: "implementada"
  },
  {
    name: "diagnosticar_conciliacao_bancaria",
    skillId: "skill-reconciliation-audit",
    capability: "reconcile_bank_statement",
    risk: "read",
    description: "Audita títulos em aberto, saldo disponível dos extratos após alocações, sugestões de conciliação (exatas, agrupadas, parciais, ambíguas e prováveis) e transferências entre contas, devolvendo apenas contagens.",
    schema: { type: "object", properties: { month: monthField }, required: ["month"], additionalProperties: false },
    approvalRoles: [],
    blocksOperator: false,
    status: "implementada"
  },
  {
    name: "explicar_match_conciliacao",
    skillId: "skill-reconciliation-match",
    capability: "reconcile_bank_statement",
    risk: "read",
    description: "Explica o match de um lançamento com códigos de evidência, sem descrição bancária, documento ou nome de contraparte.",
    schema: {
      type: "object",
      properties: { financialRecordId: { type: "string", pattern: UUID_PATTERN, minLength: 36, maxLength: 36 } },
      required: ["financialRecordId"],
      additionalProperties: false
    },
    approvalRoles: [],
    blocksOperator: false,
    status: "implementada"
  },
  {
    name: "preparar_lote_baixa",
    skillId: "skill-reconciliation-match",
    capability: "build_batch_settlement",
    risk: "write",
    description: "Prepara uma proposta de lote de baixa a partir de matches únicos. Não envia nada ao Omie e não grava conciliação.",
    schema: { type: "object", properties: { month: monthField }, required: ["month"], additionalProperties: false },
    approvalRoles: ["owner", "admin"],
    blocksOperator: true,
    status: "implementada"
  },
  {
    name: "listar_titulos_sem_comprovante",
    skillId: "skill-logistics-proof",
    capability: "evaluate_protest_risk",
    risk: "read",
    description: "Conta títulos em aberto sem comprovante de entrega completo, usando a avaliação documental existente.",
    schema: { type: "object", properties: { limit: limitField }, required: [], additionalProperties: false },
    approvalRoles: [],
    blocksOperator: false,
    status: "implementada"
  },
  {
    name: "interpretar_pedido",
    skillId: "skill-logistics-proof",
    capability: "parse_whatsapp_order",
    risk: "read",
    description: "Interpreta um pedido de WhatsApp com o parser determinístico e devolve contagens, sem nome de cliente.",
    schema: {
      type: "object",
      properties: { texto: { type: "string", minLength: 1, maxLength: 2000 } },
      required: ["texto"],
      additionalProperties: false
    },
    approvalRoles: [],
    blocksOperator: false,
    status: "implementada"
  },
  {
    name: "ocupacao_expedicao",
    skillId: "skill-logistics-proof",
    capability: "compute_fleet_cubage",
    risk: "read",
    description: "Calcula a ocupação de caixas contra a capacidade de 350 caixas do veículo de expedição.",
    schema: {
      type: "object",
      properties: { totalCaixas: { type: "integer", minimum: 0, maximum: 10000 } },
      required: ["totalCaixas"],
      additionalProperties: false
    },
    approvalRoles: [],
    blocksOperator: false,
    status: "implementada"
  },
  {
    name: "auditar_chave_nfe",
    skillId: "skill-logistics-proof",
    capability: "audit_sefaz_nfe_key",
    risk: "read",
    description: "Valida o dígito da chave de NF-e de 44 posições. Não devolve a chave.",
    schema: {
      type: "object",
      properties: { chave: { type: "string", minLength: 44, maxLength: 54 } },
      required: ["chave"],
      additionalProperties: false
    },
    approvalRoles: [],
    blocksOperator: false,
    status: "implementada"
  },
  {
    name: "gerar_lista_cobranca_documentos",
    skillId: "skill-logistics-proof",
    capability: "gerar_lista_cobranca_documentos",
    risk: "write",
    description: "Gera uma proposta de lista de cobrança documental. Não envia mensagem e não altera títulos até a confirmação.",
    schema: { type: "object", properties: { limit: limitField }, required: [], additionalProperties: false },
    approvalRoles: ["owner", "admin", "operator"],
    blocksOperator: false,
    status: "implementada"
  },
  {
    name: "ler_acessos_auditoria",
    skillId: "skill-identity-audit",
    capability: "ler_acessos_auditoria",
    risk: "read",
    description: "Resume papéis da organização e tipos recentes de auditoria, sem e-mails nem nomes.",
    schema: { type: "object", properties: {}, required: [], additionalProperties: false },
    approvalRoles: [],
    blocksOperator: false,
    status: "implementada"
  }
];

export const RUBI_SKILL_GAPS = [
  { skillId: "skill-jev-holding", note: "O motor JEV (TypeSafe, jev-1.14.0, contrato state+questions) fica como extensão, sem chamada." },
  { skillId: "skill-holding-portfolio", note: "Skill de holding permanece só conversacional. Não há ferramenta executável neste handoff." }
] as const;

export function findRubiTool(name: string): RubiToolDefinition | undefined {
  return RUBI_TOOLS.find((tool) => tool.name === name);
}
