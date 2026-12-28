import type { EnabledModulesConfig, ModuleType, NavSection, WorkspaceIconName } from "@/app/types/workspace";
import { BANKING_CENTRAL, PLATFORM_NAMES } from "./platform-names";

export type PlatformResource = {
  section: NavSection;
  module: ModuleType | "all";
  moduleLabel: string;
  title: string;
  description: string;
  icon: WorkspaceIconName;
  keywords: string;
};

export const PLATFORM_RESOURCES: PlatformResource[] = [
  { section: "integracao-omie", module: "reconciliation", moduleLabel: BANKING_CENTRAL.label, title: "Entradas — títulos do Omie", description: "Sincronizar títulos novos e alterados do Omie", icon: "integration", keywords: "omie sincronizar titulos contas pagar receber fornecedor cliente atualizar importar" },
  { section: "integracao-omie", module: "reconciliation", moduleLabel: BANKING_CENTRAL.label, title: "Entradas — extrato bancário", description: "Importar extrato OFX ou CSV do banco", icon: "import", keywords: `extrato banco ofx csv importar itau safra movimentacao bancaria ${BANKING_CENTRAL.aliases}` },
  { section: "conciliacao", module: "reconciliation", moduleLabel: BANKING_CENTRAL.label, title: "Conciliar", description: "Casar extrato com título, revisar divergências e baixar", icon: "reconciliation", keywords: `conciliar baixar baixa titulo extrato divergencia pendente sugestao casar lote ${BANKING_CENTRAL.aliases}` },
  { section: "ciclo-mensal", module: "reconciliation", moduleLabel: BANKING_CENTRAL.label, title: "Fechamento", description: "Ciclo mensal, documentos e pendências do mês", icon: "import", keywords: "fechamento ciclo mensal mes documentos competencia encerrar" },
  { section: "visao-geral", module: "finance", moduleLabel: "Finanças", title: "Caixa", description: "Saldo, entradas, saídas e qualidade dos dados", icon: "analytics", keywords: "saldo caixa visao financeira entradas saidas fluxo dinheiro" },
  { section: "movimentacoes", module: "finance", moduleLabel: "Finanças", title: "Lançamentos", description: "Movimentações financeiras e classificação", icon: "finance", keywords: "lancamentos movimentacoes classificar categoria sem classificacao despesa receita" },
  { section: "precificacao", module: "finance", moduleLabel: "Finanças", title: "Precificação", description: "Custo, margem e preço de venda", icon: "analytics", keywords: PLATFORM_NAMES.precificacao.aliases },
  { section: "torre-controle", module: "audit", moduleLabel: "Governança", title: "Torre de controle", description: "Exceções, riscos e acompanhamento da operação", icon: "control-tower", keywords: "torre controle excecoes risco diretoria acompanhamento" },
  { section: "relatorios", module: "audit", moduleLabel: "Governança", title: "Resultado de Caixa", description: "Entradas, saídas e evolução líquida do período", icon: "analytics", keywords: "dre resultado caixa relatorio periodo lucro" },
  { section: "auditoria", module: "audit", moduleLabel: "Governança", title: "Trilha de auditoria", description: "Quem fez o quê, quando e com qual evidência", icon: "audit", keywords: "auditoria trilha historico quem fez evidencia" },
  { section: "acessos", module: "audit", moduleLabel: "Governança", title: "Equipe & Identidades", description: "Usuários, papéis e acessos da organização", icon: "users", keywords: "equipe usuarios acessos permissoes papeis identidades" },
  { section: "pedidos-ha", module: "logistics", moduleLabel: "Logística", title: "Pedidos", description: "Pedidos recebidos e preparação da expedição", icon: "integration", keywords: "pedidos whatsapp expedicao caixas" },
  { section: "canhotos", module: "logistics", moduleLabel: "Logística", title: "Comprovantes e canhotos", description: "Conferência documental das entregas", icon: "delivery", keywords: "canhotos comprovantes entrega documentos" },
];

const STOPWORDS = new Set(["a", "o", "as", "os", "de", "do", "da", "dos", "das", "em", "no", "na", "para", "pra", "com", "que", "quero", "preciso", "ver", "abrir", "onde", "como", "me", "mostra", "mostrar"]);

export function normalizeSearchText(value: string): string {
  return value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function searchPlatformResources(
  query: string,
  enabledModules: EnabledModulesConfig,
  limit = 6,
  options?: { operational?: boolean }
): PlatformResource[] {
  const available = PLATFORM_RESOURCES.filter(
    (resource) => resource.module === "all" || enabledModules[resource.module]
  ).map((resource) =>
    // No operacional não há Torre orbital: a seção abre atalhos sóbrios.
    // O QA mantém a Torre com o nome de sempre.
    options?.operational && resource.section === "torre-controle"
      ? {
          ...resource,
          title: "Atalhos operacionais",
          description: "Entradas, conciliar, fechamento e acompanhamento da operação",
          icon: "shortcuts" as const,
          keywords: `${resource.keywords} atalhos operacao`
        }
      : resource
  );
  const tokens = normalizeSearchText(query).split(/[^a-z0-9]+/).filter((token) => token.length > 1 && !STOPWORDS.has(token));
  if (!tokens.length) return available.slice(0, limit);
  return available
    .map((resource) => {
      const haystack = normalizeSearchText(`${resource.title} ${resource.description} ${resource.keywords} ${resource.moduleLabel}`);
      const score = tokens.reduce((total, token) => total + (haystack.includes(token) ? 1 : 0), 0);
      return { resource, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.resource);
}
