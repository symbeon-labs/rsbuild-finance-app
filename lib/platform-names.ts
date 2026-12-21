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
  "integracao-omie": { label: "Entradas", purpose: "Títulos do Omie e extrato bancário", aliases: "omie titulos extrato importar sincronizar entradas" },
  conciliacao: { label: "Conciliar", purpose: "Casar extrato com título e baixar", aliases: "conciliacao baixar baixa divergencia lote mesa" },
  "ciclo-mensal": { label: "Fechamento", purpose: "Ciclo mensal e documentos do mês", aliases: "ciclo mensal fechamento documentos competencia" },
  "visao-geral": { label: "Caixa", purpose: "Saldo, entradas e saídas", aliases: "visao financeira saldo fluxo caixa dinheiro" },
  movimentacoes: { label: "Lançamentos", purpose: "Movimentações e classificação", aliases: "movimentacoes lancamentos classificar categoria" },
  precificacao: { label: "Precificação", purpose: "Custo, margem e preço de venda", aliases: "preco precificacao margem custo tabela preco venda" },
  "torre-controle": { label: "Torre de controle", purpose: "Exceções e acompanhamento da operação", aliases: "torre excecoes risco diretoria" },
  relatorios: { label: "Resultado", purpose: "Resultado de caixa do período", aliases: "dre resultado caixa relatorio lucro" },
  auditoria: { label: "Auditoria", purpose: "Quem fez o quê, com evidência", aliases: "trilha auditoria historico evidencia" },
  acessos: { label: "Equipe", purpose: "Usuários, papéis e acessos", aliases: "equipe usuarios acessos permissoes identidades" },
  "pedidos-ha": { label: "Pedidos", purpose: "Pedidos e expedição", aliases: "pedidos whatsapp expedicao" },
  canhotos: { label: "Canhotos", purpose: "Comprovantes de entrega", aliases: "canhotos comprovantes entrega" },
} as const satisfies Record<string, PlatformName>;

export type NamedSection = keyof typeof PLATFORM_NAMES;

export function platformLabel(section: string): string {
  return (PLATFORM_NAMES as Record<string, PlatformName>)[section]?.label ?? section;
}
