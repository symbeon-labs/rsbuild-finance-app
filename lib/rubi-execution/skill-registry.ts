import type { RubiSkill } from "../rubi-context";

/** Canonical contextual skill registry. Skills describe expertise, never authorization. */
export const RUBI_SKILL_REGISTRY: RubiSkill[] = [
  {
    id: "skill-dre-review",
    title: "Auditar DRE gerencial",
    subtitle: "Revisar critérios de caixa, transferências e categorias não classificadas",
    category: "governance",
    engine: "skill",
    statusLabel: "Skill · Contexto ativo",
    targetSection: "relatorios",
    requiredModule: "audit",
    operationalOnly: true,
    prioritySections: ["relatorios", "torre-controle", "visao-geral"],
    promptTemplate: "Quais pontos de atenção exigem revisão na DRE gerencial e classificações deste workspace?"
  },
  {
    id: "skill-torre-briefing",
    title: "Briefing da Torre de Controle",
    subtitle: "Priorizar riscos, aprovações pendentes e desvios de governança",
    category: "governance",
    engine: "jev",
    statusLabel: "JEV · Decisão",
    targetSection: "torre-controle",
    requiredModule: "audit",
    operationalOnly: true,
    prioritySections: ["torre-controle", "workspace", "auditoria", "acessos"],
    promptTemplate: "Monte o resumo executivo da Torre de Controle: riscos, bloqueios e próximas decisões."
  },
  {
    id: "skill-ofx-intake",
    title: "Checklist de importação OFX/ERP",
    subtitle: "Validar período, extratos duplicados e vínculo com contas",
    category: "finance",
    engine: "skill",
    statusLabel: "Skill · Finanças",
    targetSection: "importacoes",
    requiredModule: "finance",
    operationalOnly: true,
    prioritySections: ["importacoes", "movimentacoes", "operacoes-lote"],
    promptTemplate: "Como preparar e validar uma nova importação OFX ou sincronização Omie sem gerar duplicidades?"
  },
  {
    id: "skill-reconciliation-audit",
    title: "Auditar conciliação & transferências",
    subtitle: "Mapear matches exatos, agrupados, parciais e transferências entre contas",
    category: "reconciliation",
    engine: "jev",
    statusLabel: "JEV · Conciliação",
    targetSection: "conciliacao",
    requiredModule: "reconciliation",
    operationalOnly: true,
    prioritySections: ["conciliacao", "baixas", "visao-geral", "workspace"],
    promptTemplate: "Audite a conciliação bancária do mês: quantos matches exatos, agrupados, parciais, ambíguos e transferências internas existem?"
  },
  {
    id: "skill-reconciliation-match",
    title: "Assistente de baixas & match",
    subtitle: "Identificar títulos divergentes e regras sugeridas de conciliação",
    category: "reconciliation",
    engine: "jev",
    statusLabel: "JEV · Conciliação",
    targetSection: "baixas",
    requiredModule: "reconciliation",
    operationalOnly: true,
    prioritySections: ["baixas", "conciliacao"],
    promptTemplate: "Quais critérios o motor JEV e a conciliação usam para destravar baixas divergentes?"
  },
  {
    id: "skill-logistics-proof",
    title: "Conferir canhotos e entregas",
    subtitle: "Cruzar pedidos entregues sem comprovante vinculado ao financeiro",
    category: "logistics",
    engine: "skill",
    statusLabel: "Skill · Logística",
    targetSection: "canhotos",
    requiredModule: "logistics",
    operationalOnly: true,
    prioritySections: ["pedidos-ha", "canhotos"],
    promptTemplate: "Como auditar canhotos pendentes e vincular entregas confirmadas às baixas?"
  },
  {
    id: "skill-identity-audit",
    title: "Revisar identidades e auditoria",
    subtitle: "Validar papéis RBAC e trilha recente de alterações",
    category: "governance",
    engine: "skill",
    statusLabel: "Skill · Segurança",
    targetSection: "acessos",
    requiredModule: "audit",
    prioritySections: ["acessos", "auditoria", "torre-controle"],
    promptTemplate: "O que verificar em Equipe & Identidades e na Trilha de Auditoria deste ambiente?"
  },
  {
    id: "skill-jev-holding",
    title: "Orquestrar JEV & IAs conectadas",
    subtitle: "Gerenciar catálogo intelligence_registry, APIs LLM e permissões",
    category: "jev",
    engine: "jev",
    statusLabel: "JEV · Orquestração",
    targetSection: "agentes",
    holdingOnly: true,
    prioritySections: ["agentes", "workspace", "projetos"],
    promptTemplate: "Explique como conectar o motor JEV, uma skill do sistema e uma API LLM gratuita com segurança multi-tenant."
  },
  {
    id: "skill-holding-portfolio",
    title: "Pulso executivo da Holding",
    subtitle: "Consolidar entregas de sprints, workspaces e pendências críticas",
    category: "governance",
    engine: "llm",
    statusLabel: "Canal LLM · Holding",
    targetSection: "projetos",
    holdingOnly: true,
    prioritySections: ["workspace", "projetos", "sandbox", "mensagens"],
    promptTemplate: "Resuma as prioridades de entrega entre RSBUILD Holding, Mundo do Sabor e Hub Açaí."
  }
];

export function findRubiSkill(id: string): RubiSkill | undefined {
  return RUBI_SKILL_REGISTRY.find((skill) => skill.id === id);
}
