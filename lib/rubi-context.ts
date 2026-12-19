import type { EnabledModulesConfig, ModuleType, NavSection } from "../app/types/workspace";
import { canAccessWorkspaceSection } from "./workspace-module-access";

export type RubiChannelEngine = "skill" | "llm" | "jev" | "workspace";

export const RUBI_ADVANCED_CHANNEL_ALLOWLIST = ["neo.sh1w4@gmail.com"] as const;

export function canAccessRubiAdvancedChannel(userEmail?: string | null): boolean {
  if (!userEmail) return false;
  const normalized = userEmail.trim().toLowerCase();
  return RUBI_ADVANCED_CHANNEL_ALLOWLIST.includes(
    normalized as (typeof RUBI_ADVANCED_CHANNEL_ALLOWLIST)[number]
  );
}

export interface RubiWorkspaceContext {
  organizationId?: string;
  organizationSlug?: string;
  companyName?: string;
  activeModule?: ModuleType;
  currentSection?: NavSection | string;
  enabledModules?: EnabledModulesConfig;
  userRole?: string;
  userEmail?: string;
  selectedReconciliation?: {
    date: string;
    description: string;
    amount: number;
    direction: "entrada" | "saída";
    bankName: string;
    title?: { documentNumber: string; counterparty: string; amount: number; dueDate: string; confidence: string; amountDifference: number; evidence: string[] };
  };
}

export interface RubiSkill {
  id: string;
  title: string;
  subtitle: string;
  category: "skill" | "jev" | "finance" | "reconciliation" | "logistics" | "governance";
  engine: RubiChannelEngine;
  statusLabel: string;
  targetSection?: NavSection;
  promptTemplate: string;
  requiredModule?: ModuleType;
  holdingOnly?: boolean;
  operationalOnly?: boolean;
  prioritySections?: string[];
}

export interface RubiWorkspaceStep {
  id: string;
  title: string;
  domain: string;
  badge: string;
  summary: string;
  highlights: string[];
  targetSection: NavSection;
  ctaLabel: string;
}

export interface RubiSectionMeta {
  title: string;
  domain: string;
  brief: string;
}

export const DEFAULT_ENABLED_MODULES: EnabledModulesConfig = {
  finance: true,
  reconciliation: true,
  logistics: false,
  audit: true
};

const SECTION_META: Record<string, RubiSectionMeta> = {
  workspace: {
    title: "Início do Workspace",
    domain: "Operação",
    brief: "Visão consolidada dos módulos habilitados e atalhos críticos do dia."
  },
  "visao-geral": {
    title: "Visão Financeira",
    domain: "Finanças",
    brief: "Indicadores de receita, despesas e fluxo consolidado do período."
  },
  movimentacoes: {
    title: "Lançamentos Financeiros",
    domain: "Finanças",
    brief: "Revisão de categorias, centros de custo e pendências de classificação."
  },
  "operacoes-lote": {
    title: "Operações em Lote",
    domain: "Finanças",
    brief: "Edição, reclassificação e saneamento em massa com rastreabilidade."
  },
  importacoes: {
    title: "Importações (OFX & Omie)",
    domain: "Finanças",
    brief: "Ingestão de extratos bancários e sincronização ERP sem duplicidade."
  },
  baixas: {
    title: "Baixas & Títulos",
    domain: "Conciliação",
    brief: "Confronto entre títulos a receber/pagar e liquidações identificadas."
  },
  conciliacao: {
    title: "Conciliação Bancária",
    domain: "Conciliação",
    brief: "Vinculação de movimentações do extrato com recebíveis e regras."
  },
  "pedidos-ha": {
    title: "Pedidos Logísticos",
    domain: "Logística",
    brief: "Acompanhamento de pedidos em trânsito e fila de entregas."
  },
  canhotos: {
    title: "Canhotos & Comprovação",
    domain: "Logística",
    brief: "Conferência de assinaturas e vínculo direto com faturamento."
  },
  "torre-controle": {
    title: "Torre de Controle",
    domain: "Governança",
    brief: "Semáforo de riscos, fechamento pendente e fila de aprovações."
  },
  relatorios: {
    title: "Resultado de Caixa",
    domain: "Governança",
    brief: "Demonstrativo em base de caixa, critérios de apuração e importação de dados."
  },
  acessos: {
    title: "Equipe & Identidades",
    domain: "Governança",
    brief: "Controle de papéis, identidades vinculadas e acessos do workspace."
  },
  auditoria: {
    title: "Trilha de Auditoria",
    domain: "Governança",
    brief: "Registro cronológico de ações críticas, alterações e aprovações."
  },
  agentes: {
    title: "Governança de IAs & JEV",
    domain: "Automação",
    brief: "Catálogo intelligence_registry, grants multi-tenant e motores de decisão."
  },
  projetos: {
    title: "Projetos & Sprints",
    domain: "Holding RSBUILD",
    brief: "Portfólio executivo de entregas, sprints e insumos pendentes."
  },
  sandbox: {
    title: "Laboratório Sandbox",
    domain: "Holding RSBUILD",
    brief: "Validação segura de fluxos isolados antes de promover ao cliente."
  },
  mensagens: {
    title: "Leads & Contato",
    domain: "Holding RSBUILD",
    brief: "Triagem de demandas recebidas e direcionamento comercial."
  }
};

const SKILL_CATALOG: RubiSkill[] = [
  {
    id: "skill-dre-review",
    title: "Auditar Resultado de Caixa",
    subtitle: "Revisar critérios de caixa, transferências e categorias não classificadas",
    category: "governance",
    engine: "skill",
    statusLabel: "Skill · Contexto ativo",
    targetSection: "relatorios",
    requiredModule: "audit",
    operationalOnly: true,
    prioritySections: ["relatorios", "torre-controle", "visao-geral"],
    promptTemplate: "Quais pontos de atenção exigem revisão no Resultado de Caixa e classificações deste workspace?"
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

export function isHoldingWorkspace(ctx?: RubiWorkspaceContext): boolean {
  return ctx?.organizationSlug === "rsbuild";
}

export function resolveEnabledModules(ctx?: RubiWorkspaceContext): EnabledModulesConfig {
  return ctx?.enabledModules ?? DEFAULT_ENABLED_MODULES;
}

export function getRubiSectionMeta(section?: string, userEmail?: string | null): RubiSectionMeta {
  if (section === "agentes" && !canAccessRubiAdvancedChannel(userEmail)) {
    return {
      title: "Área restrita",
      domain: "Workspace",
      brief: "Esta área não está disponível para este perfil."
    };
  }
  if (section && SECTION_META[section]) {
    return SECTION_META[section];
  }
  return {
    title: "Contexto Operacional",
    domain: "Workspace",
    brief: "Canal contextual pronto para acionar skills, regras do JEV e LLM gratuito."
  };
}

/**
 * Returns workspace-tailored skills sorted so items matching the active screen come first.
 */
export function resolveContextualSkills(ctx?: RubiWorkspaceContext): RubiSkill[] {
  const isHolding = isHoldingWorkspace(ctx);
  const modules = resolveEnabledModules(ctx);
  const section = ctx?.currentSection ?? "workspace";

  // Holding-only skills and orchestration details are private to the designated owner.
  if (isHolding && !canAccessRubiAdvancedChannel(ctx?.userEmail)) return [];

  const eligible = SKILL_CATALOG.filter((skill) => {
    if (skill.holdingOnly && !isHolding) return false;
    if (skill.operationalOnly && isHolding) return false;
    if (!isHolding && skill.requiredModule && !modules[skill.requiredModule]) return false;
    if (!isHolding && skill.targetSection && !canAccessWorkspaceSection(skill.targetSection, modules)) {
      return false;
    }
    return true;
  });

  return [...eligible].sort((a, b) => {
    const aPriority = a.prioritySections?.indexOf(section) ?? -1;
    const bPriority = b.prioritySections?.indexOf(section) ?? -1;
    const aScore = aPriority >= 0 ? 100 - aPriority : 0;
    const bScore = bPriority >= 0 ? 100 - bPriority : 0;
    return bScore - aScore;
  });
}

/**
 * Dynamically builds the workspace map ("Mapa do Workspace") replacing the stale static cycle tour.
 * Disabled modules (such as logistics on QA environments) are automatically omitted.
 */
export function buildContextualWorkspaceMap(ctx?: RubiWorkspaceContext): RubiWorkspaceStep[] {
  const company = ctx?.companyName?.trim() || (isHoldingWorkspace(ctx) ? "RSBUILD Holding" : "Workspace Operacional");
  const isHolding = isHoldingWorkspace(ctx);
  const modules = resolveEnabledModules(ctx);

  if (isHolding) {
    const holdingSteps: RubiWorkspaceStep[] = [
      {
        id: "holding-home",
        title: `Central de Controle · ${company}`,
        domain: "Holding & Operações",
        badge: "Ativo na Holding",
        summary: "Painel executivo para alternar entre empresas integradas, monitorar saúde operacional e acompanhar indicadores do grupo.",
        highlights: [
          "Visão consolidada dos workspaces operacionais conectados.",
          "Acesso direto às trilhas de projetos, leads e sandbox de QA.",
          "Assistente contextual disponível para apoiar a rotina da organização."
        ],
        targetSection: "workspace",
        ctaLabel: "Ir para Início"
      },
      {
        id: "holding-projects",
        title: "Projetos, Sprints & Entregas",
        domain: "Gestão Executiva",
        badge: "Portfólio Ativo",
        summary: "Acompanhe frentes de implantação, backlog técnico e pendências de insumos por cliente em uma linha contínua.",
        highlights: [
          "Visibilidade clara entre código entregue, validação e pendências do cliente.",
          "Filtros por workspace conectado sem vazar dados entre tenants.",
          "Base para automações de resumo semanal via canal contextual."
        ],
        targetSection: "projetos",
        ctaLabel: "Abrir Projetos"
      },
      {
        id: "holding-security",
        title: "Equipe, Identidades & Auditoria",
        domain: "Governança & Risco",
        badge: "Rastreabilidade",
        summary: "Controle papéis de acesso e acompanhe toda ação relevante na trilha imutável de auditoria da plataforma.",
        highlights: [
          "Botão e aba dedicados para Equipe & Identidades (RBAC).",
          "Logs cronológicos filtráveis por usuário, ação e contexto.",
          "Fechamento seguro antes de promover recursos ao ar."
        ],
        targetSection: "acessos",
        ctaLabel: "Ver Identidades"
      }
    ];
    return canAccessRubiAdvancedChannel(ctx?.userEmail)
      ? [
          ...holdingSteps.slice(0, 2),
          {
            id: "holding-agents",
            title: "Governança de IAs, Skills & JEV",
            domain: "Automação & LLM",
            badge: "Pronto para Integração",
            summary: "Catálogo central (`intelligence_registry`) para registrar o motor JEV, skills operacionais e APIs LLM gratuitas com grants por empresa.",
            highlights: [
              "Separação explícita entre LLMs, Agentes e Motores de Decisão (JEV).",
              "Credenciais cifradas no servidor — nenhum segredo exposto no cliente.",
              "Autorização granular por organização e ambiente."
            ],
            targetSection: "agentes",
            ctaLabel: "Abrir Governança de IAs"
          },
          ...holdingSteps.slice(2)
        ]
      : holdingSteps;
  }

  const steps: RubiWorkspaceStep[] = [
    {
      id: "tenant-home",
      title: `Mapa Operacional · ${company}`,
      domain: "Início do Workspace",
      badge: "Contextualizado",
      summary: "Seu workspace exibe somente os módulos habilitados para esta organização, mantendo foco total na rotina da equipe.",
      highlights: [
        `Módulos ativos: ${formatEnabledModulesList(modules)}.`,
        "A Rubi adapta atalhos e skills à tela em que você está agora.",
        "Tema claro Sand e escuro Obsidian sincronizados em todos os painéis."
      ],
      targetSection: "workspace",
      ctaLabel: "Ir para Início"
    }
  ];

  if (modules.finance) {
    steps.push({
      id: "tenant-finance",
      title: "Finanças & Ingestão OFX / ERP",
      domain: "Módulo Financeiro",
      badge: "Habilitado",
      summary: "Importe extratos bancários OFX/CSV ou sincronize o Omie para manter lançamentos e fluxo de caixa sempre saneados.",
      highlights: [
        "Visão financeira com indicadores de entradas, saídas e resultado.",
        "Prevenção contra lançamentos duplicados na janela de importação.",
        "Operações em lote para categorizar pendências com agilidade."
      ],
      targetSection: "importacoes",
      ctaLabel: "Ir para Importações"
    });
  }

  if (modules.reconciliation) {
    steps.push({
      id: "tenant-reconciliation",
      title: "Conciliação & Gestão de Baixas",
      domain: "Conciliação ERP",
      badge: "Habilitado",
      summary: "Confronte títulos a receber/pagar contra movimentações bancárias e resolva divergências antes do fechamento.",
      highlights: [
        "Match assistido por valor, data e contraparte.",
        "Fila clara de baixas pendentes e justificativas auditáveis.",
        "Preparado para regras determinísticas do motor JEV."
      ],
      targetSection: "baixas",
      ctaLabel: "Ir para Baixas"
    });
  }

  if (modules.logistics) {
    steps.push({
      id: "tenant-logistics",
      title: "Logística & Canhotos",
      domain: "Operação de Entregas",
      badge: "Habilitado",
      summary: "Monitore pedidos expedidos, conferência de canhotos assinados e vínculo direto com o faturamento.",
      highlights: [
        "Rastreamento ponta a ponta entre pedido e entrega.",
        "Redução de extravio na cobrança de títulos vinculados.",
        "Alertas prioritários na Rubi quando houver canhotos críticos."
      ],
      targetSection: "pedidos-ha",
      ctaLabel: "Ir para Logística"
    });
  }

  if (modules.audit) {
    steps.push({
      id: "tenant-governance-tower",
      title: "Torre de Controle & Resultado de Caixa",
      domain: "Governança Executiva",
      badge: "Habilitado",
      summary: "A Governança abre pela Torre de Controle para priorizar alertas, seguindo para Resultado de Caixa, Identidades e Trilha de Auditoria.",
      highlights: [
        "Torre de Controle como primeiro ponto tático após o Início.",
        "Resultado de Caixa com recebimento de dados integrado.",
        "Equipe & Identidades acessível no menu e no cabeçalho da Torre."
      ],
      targetSection: "torre-controle",
      ctaLabel: "Ir para Torre de Controle"
    });
  }

  return steps;
}

export function formatEnabledModulesList(modules: EnabledModulesConfig): string {
  const labels: string[] = [];
  if (modules.finance) labels.push("Finanças");
  if (modules.reconciliation) labels.push("Conciliação");
  if (modules.logistics) labels.push("Logística");
  if (modules.audit) labels.push("Governança");
  return labels.length > 0 ? labels.join(" · ") : "Navegação base";
}

export interface LocalRubiBriefResult {
  reply: string;
  suggestedSection?: NavSection;
  matchedSkill?: RubiSkill;
  mode: "local_context";
}

/**
 * Deterministic contextual response used when no external free LLM API key is active yet
 * or as fast local guidance grounded strictly in the user's current workspace and module state.
 */
export function buildLocalRubiAssistReply(
  prompt: string,
  ctx?: RubiWorkspaceContext
): LocalRubiBriefResult {
  const meta = getRubiSectionMeta(ctx?.currentSection, ctx?.userEmail);
  const skills = resolveContextualSkills(ctx);
  const canSeeAdvancedDetails = canAccessRubiAdvancedChannel(ctx?.userEmail);
  const modules = resolveEnabledModules(ctx);
  const company = ctx?.companyName?.trim() || (isHoldingWorkspace(ctx) ? "RSBUILD Holding" : "este workspace");
  const normalized = prompt.trim().toLowerCase();

  const matchedSkill =
    skills.find((s) => normalized && (s.promptTemplate.toLowerCase() === normalized || normalized.includes(s.title.toLowerCase()))) ??
    skills.find((s) => {
      if (!normalized) return false;
      const keywords = [s.category, s.engine, s.targetSection ?? ""].filter(Boolean);
      return keywords.some((kw) => normalized.includes(kw));
    }) ??
    skills[0];

  const lines: string[] = [
    `Contexto ativo: **${company}** · **${meta.title}** (${meta.domain}).`,
    meta.brief
  ];

  if (ctx?.selectedReconciliation) {
    const movement = ctx.selectedReconciliation;
    const money = (value: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
    lines.push(`Movimento selecionado: ${movement.date} · ${movement.direction} de ${money(movement.amount)} · ${movement.bankName}.`);
    if (movement.title) {
      lines.push(`Título relacionado: ${movement.title.counterparty} · documento ${movement.title.documentNumber} · vencimento ${movement.title.dueDate} · valor ${money(movement.title.amount)}.`);
      lines.push(`Correspondência ${movement.title.confidence}; diferença ${money(movement.title.amountDifference)}. Evidências: ${movement.title.evidence.join(", ") || "sem evidências detalhadas"}. A sugestão exige conferência humana antes da baixa.`);
    } else {
      lines.push("Nenhum título relacionado está aberto para o movimento selecionado. Não recomende uma baixa sem título correspondente.");
    }
  }

  if (!isHoldingWorkspace(ctx)) {
    lines.push(`Módulos habilitados aqui: ${formatEnabledModulesList(modules)}.`);
  }

  if (matchedSkill) {
    lines.push(
      `Skill contextual sugerida: **${matchedSkill.title}** (${matchedSkill.statusLabel}) — ${matchedSkill.subtitle}.`
    );
  }

  if (canSeeAdvancedDetails) {
    lines.push(
      "Canal pronto para conectar **API LLM gratuita** (Gemini / Groq / OpenRouter) e o motor **JEV** via servidor sem expor chaves no navegador."
    );
  }

  return {
    reply: lines.join("\n\n"),
    suggestedSection: matchedSkill?.targetSection,
    matchedSkill,
    mode: "local_context"
  };
}
