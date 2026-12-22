/**
 * Biblioteca de nomes da plataforma (SEO operacional).
 *
 * Um nome canônico por recurso: curto, verbo ou substantivo que a operação
 * já usa, sem jargão de sistema. Aliases alimentam a busca da Central —
 * é assim que a diretoria encontra pelo nome que ela conhece.
 */
export type PlatformName = {
  /** Nome exibido no menu e nas telas. */
  label: string;
  /** O que a pessoa faz ali, em uma frase. */
  purpose: string;
  /** Como as pessoas chamam isso no dia a dia (busca). */
  aliases: string;
};

export const PLATFORM_NAMES = {
  workspace: { label: "Central", purpose: "Buscar qualquer recurso e ver o painel do dia", aliases: "inicio home pagina inicial buscar procura central" },
  "integracao-omie": { label: "Entradas", purpose: "Títulos do Omie e extrato bancário", aliases: "omie titulos extrato importar sincronizar entradas gestao bancaria banco contas" },
  conciliacao: { label: "Conciliar", purpose: "Casar extrato com título e baixar", aliases: "conciliacao baixar baixa divergencia lote mesa gestao bancaria banco" },
  "ciclo-mensal": { label: "Fechamento", purpose: "Ciclo mensal e documentos do mês", aliases: "ciclo mensal fechamento documentos competencia gestao bancaria banco" },
  "visao-geral": { label: "Caixa", purpose: "Saldo, entradas e saídas", aliases: "visao financeira saldo fluxo caixa dinheiro" },
  movimentacoes: { label: "Lançamentos", purpose: "Movimentações e classificação", aliases: "movimentacoes lancamentos classificar categoria" },
  precificacao: { label: "Precificação", purpose: "Custo, margem e preço de venda", aliases: "preco precificacao margem custo tabela preco venda" },
  "torre-controle": { label: "Torre de controle", purpose: "Exceções e acompanhamento da operação", aliases: "torre excecoes risco diretoria" },
  relatorios: { label: "Resultado", purpose: "Resultado de caixa do período", aliases: "dre resultado caixa relatorio lucro" },
  auditoria: { label: "Auditoria", purpose: "Quem fez o quê, com evidência", aliases: "trilha auditoria historico evidencia" },
  acessos: { label: "Equipe", purpose: "Usuários, papéis, acessos e taxas bancárias", aliases: "equipe usuarios acessos permissoes identidades taxas tarifas bancarias safrapay percentual contratado" },
  "pedidos-ha": { label: "Pedidos", purpose: "Pedidos e expedição", aliases: "pedidos whatsapp expedicao" },
  canhotos: { label: "Canhotos", purpose: "Comprovantes de entrega", aliases: "canhotos comprovantes entrega" },
} as const satisfies Record<string, PlatformName>;

export type NamedSection = keyof typeof PLATFORM_NAMES;

/**
 * Central de Gestão Bancária (decisão do PR #266): o módulo principal que
 * reúne Entradas → Conciliar → Fechamento. Não é uma tela nova nem troca a
 * licença (`reconciliation`); é o nome canônico do agrupamento. O Ciclo
 * Mensal é a dimensão transversal de período/competência que atravessa as
 * três telas — não um módulo-raiz.
 */
export const BANKING_CENTRAL: PlatformName = {
  label: "Central de Gestão Bancária",
  purpose: "Entradas, conciliar e fechamento das contas e extratos",
  aliases: "central gestao bancaria banco bancos contas extratos conciliacao"
};

export const BANKING_CENTRAL_SECTIONS = ["integracao-omie", "conciliacao", "ciclo-mensal"] as const;

export type BankingCentralSection = (typeof BANKING_CENTRAL_SECTIONS)[number];

export function isBankingCentralSection(section: string): section is BankingCentralSection {
  return (BANKING_CENTRAL_SECTIONS as readonly string[]).includes(section);
}

export function platformLabel(section: string): string {
  return (PLATFORM_NAMES as Record<string, PlatformName>)[section]?.label ?? section;
}
