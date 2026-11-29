"use client";

import { useMemo, useState } from "react";
import { getAllGuides, type GuideConfig } from "@/lib/guides";

type Audience = "Direção" | "Gestão" | "Operação";
type HelpArticle = {
  id: string;
  title: string;
  description: string;
  category: string;
  audience: Audience[];
  guidance: string[];
  cautions?: string[];
  tourId?: string;
};

const ARTICLES: HelpArticle[] = [
  {
    id: "torre-controle",
    title: "Torre de Controle",
    description: "Leia a visão executiva, identifique exceções e acompanhe recomendações e indicadores.",
    category: "Gestão e análise",
    audience: ["Direção", "Gestão"],
    guidance: [
      "Comece pelo contexto do período e da organização selecionada.",
      "Leia os indicadores considerando a origem e a disponibilidade dos dados apresentados.",
      "Use as áreas de síntese, governança e recomendações para localizar pontos que exigem atenção.",
      "Abra a área operacional correspondente antes de tomar uma decisão ou solicitar uma correção."
    ],
    cautions: [
      "Indicadores dependem da cobertura e da atualização das fontes disponíveis.",
      "Uma recomendação ou sinalização não substitui a conferência do registro de origem."
    ]
  },
  {
    id: "visao-geral",
    title: "Visão geral financeira",
    description: "Entenda o resumo do período e navegue até os registros que compõem os indicadores.",
    category: "Gestão e análise",
    audience: ["Direção", "Gestão", "Operação"],
    guidance: [
      "Confira a organização ativa e o período selecionado.",
      "Leia entradas, saídas e demais indicadores conforme os rótulos apresentados na tela.",
      "Use os atalhos disponíveis para abrir a lista de movimentações ou iniciar uma importação.",
      "Quando um valor parecer inesperado, confira os registros de origem antes de concluir que há divergência."
    ],
    cautions: ["Ausência de registros, dados parciais e falha de consulta são situações diferentes."]
  },
  {
    id: "movimentacoes",
    title: "Movimentações financeiras",
    description: "Localize, filtre e confira os lançamentos financeiros disponíveis.",
    category: "Rotina financeira",
    audience: ["Gestão", "Operação"],
    guidance: [
      "Ajuste o período e os filtros para reduzir a lista ao conjunto que deseja conferir.",
      "Confira data, descrição, valor, direção, conta e status do registro.",
      "Use a identificação de origem para entender de onde veio a informação.",
      "Quando necessário, utilize as opções de exportação disponíveis na tela."
    ],
    cautions: ["Uma movimentação importada não significa, por si só, que um título foi baixado ou conciliado."],
    tourId: "movimentacoes"
  },
  {
    id: "importacoes",
    title: "Importação de arquivos",
    description: "Prepare arquivos financeiros e confira os dados antes de concluir uma importação.",
    category: "Rotina financeira",
    audience: ["Gestão", "Operação"],
    guidance: [
      "Abra Importações e selecione o arquivo que deseja enviar.",
      "Aguarde a leitura e confira a prévia apresentada pelo sistema.",
      "Revise datas, valores, descrições, conta e demais campos reconhecidos.",
      "Só confirme depois de verificar se o conteúdo corresponde ao arquivo e à organização selecionada.",
      "Após concluir, consulte as movimentações para verificar os registros importados."
    ],
    cautions: ["Não importe o mesmo arquivo repetidamente para tentar corrigir uma prévia incorreta. Investigue a causa primeiro."],
    tourId: "importacoes"
  },
  {
    id: "conciliacao",
    title: "Conciliação bancária",
    description: "Compare movimentações bancárias com títulos e revise correspondências e divergências.",
    category: "Conferência e controle",
    audience: ["Gestão", "Operação"],
    guidance: [
      "Selecione a conta bancária e o conjunto de registros que deseja analisar.",
      "Confira se os extratos e os títulos necessários estão disponíveis para comparação.",
      "Revise cada correspondência sugerida considerando valor, data e identificação do documento.",
      "Investigue itens sem correspondência e divergências antes de confirmar qualquer decisão.",
      "Consulte o resultado da operação e os registros relacionados."
    ],
    cautions: [
      "Correspondência sugerida não é conciliação confirmada.",
      "Não aprove uma correspondência apenas porque os valores são iguais; confira também contexto e origem."
    ],
    tourId: "conciliacao"
  },
  {
    id: "baixas",
    title: "Baixas e liquidações",
    description: "Acompanhe títulos e revise os itens antes de executar ações de baixa.",
    category: "Conferência e controle",
    audience: ["Gestão", "Operação"],
    guidance: [
      "Filtre os títulos pela natureza, situação e período desejados.",
      "Confira os dados do título e sua relação com a movimentação bancária.",
      "Revise divergências e pendências antes de selecionar uma ação.",
      "Em operações em lote, confira a seleção e o resumo antes de prosseguir.",
      "Verifique o resultado apresentado após a execução."
    ],
    cautions: ["Exportar um arquivo de baixa não significa que o ERP de destino já recebeu ou processou o arquivo."],
    tourId: "baixas"
  },
  {
    id: "operacoes-lote",
    title: "Operações em lote",
    description: "Organize uma seleção de movimentações e confira o resumo antes de encaminhar a operação.",
    category: "Rotina financeira",
    audience: ["Gestão", "Operação"],
    guidance: [
      "Selecione somente os registros que pertencem ao mesmo objetivo operacional.",
      "Confira a quantidade selecionada e os totais de entradas, saídas e saldo líquido.",
      "Revise a lista selecionada e remova itens que não devem fazer parte do lote.",
      "Encaminhe para a próxima etapa somente depois da conferência."
    ],
    cautions: ["A seleção do lote é uma etapa de preparação; não equivale a liquidar títulos ou alterar automaticamente o status financeiro."],
    tourId: "operacoes_lote"
  },
  {
    id: "dre",
    title: "DRE gerencial",
    description: "Acompanhe a classificação gerencial e identifique itens que precisam de revisão.",
    category: "Gestão e análise",
    audience: ["Direção", "Gestão"],
    guidance: [
      "Confira os indicadores de governança e a situação das classificações.",
      "Priorize os itens apresentados na fila de revisão.",
      "Verifique a classificação e a justificativa antes de aprovar ou corrigir um item.",
      "Utilize a exportação disponível quando precisar levar os dados para outra ferramenta."
    ],
    cautions: ["Classificação sugerida ou pendente de revisão não deve ser tratada como classificação final."],
    tourId: "dre"
  },
  {
    id: "erp-settings",
    title: "Configurações de exportação ERP",
    description: "Ajuste o formato e o mapeamento de campos para arquivos de exportação.",
    category: "Configurações",
    audience: ["Gestão", "Operação"],
    guidance: [
      "Selecione o formato de ERP disponível para o processo.",
      "Confira o mapeamento entre os campos do RSBUILD e os campos esperados no arquivo.",
      "Defina como padrão somente depois de validar o formato.",
      "Gere uma exportação de conferência e valide o arquivo antes de utilizá-lo no sistema de destino."
    ],
    cautions: ["A geração do arquivo não confirma a importação ou o processamento pelo ERP."],
    tourId: "erp_settings"
  }
];

const FILTERS = ["Todos", "Direção", "Gestão", "Operação"] as const;

export function HelpCenterModal({
  onClose,
  onStartTour
}: {
  onClose: () => void;
  onStartTour: (guideId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [audience, setAudience] = useState<(typeof FILTERS)[number]>("Todos");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const tours = useMemo(() => new Map<string, GuideConfig>(getAllGuides().map((guide) => [guide.id, guide] as const)), []);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase("pt-BR");
    return ARTICLES.filter((article) => {
      const matchesAudience = audience === "Todos" || article.audience.includes(audience);
      const searchable = [article.title, article.description, article.category, ...article.guidance, ...(article.cautions || [])].join(" ").toLocaleLowerCase("pt-BR");
      return matchesAudience && (!normalized || searchable.includes(normalized));
    });
  }, [query, audience]);

  const selected = ARTICLES.find((article) => article.id === selectedId) || null;

  return (
    <div className="help-center-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="help-center-modal" role="dialog" aria-modal="true" aria-labelledby="help-center-title">
        <header className="help-center-header">
          <div>
            <span className="help-center-eyebrow">RSBUILD · CENTRAL DE CONHECIMENTO</span>
            <h2 id="help-center-title">Como podemos ajudar?</h2>
            <p>Orientações práticas para acompanhar e executar as rotinas financeiras.</p>
          </div>
          <button type="button" className="help-center-close" onClick={onClose} aria-label="Fechar central de ajuda">×</button>
        </header>

        <div className="help-center-search">
          <span aria-hidden="true">⌕</span>
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar por assunto, tarefa ou dúvida…" aria-label="Buscar na central de ajuda" />
          {query && <button type="button" onClick={() => setQuery("")}>Limpar</button>}
        </div>

        <nav className="help-center-filters" aria-label="Filtrar guias por perfil">
          {FILTERS.map((filter) => (
            <button key={filter} type="button" className={audience === filter ? "is-active" : ""} onClick={() => setAudience(filter)} aria-pressed={audience === filter}>{filter}</button>
          ))}
        </nav>

        <div className="help-center-body">
          {selected ? (
            <article className="help-center-article">
              <button type="button" className="help-center-back" onClick={() => setSelectedId(null)}>← Todos os guias</button>
              <span className="help-center-category">{selected.category}</span>
              <h3>{selected.title}</h3>
              <p className="help-center-description">{selected.description}</p>
              <div className="help-center-audience">{selected.audience.map((item) => <span key={item}>{item}</span>)}</div>
              <h4>Como realizar</h4>
              <ol>{selected.guidance.map((step, index) => <li key={index}><span>{String(index + 1).padStart(2, "0")}</span><p>{step}</p></li>)}</ol>
              {!!selected.cautions?.length && <aside className="help-center-cautions"><strong>Importante</strong>{selected.cautions.map((caution) => <p key={caution}>{caution}</p>)}</aside>}
              {selected.tourId && tours.has(selected.tourId) && (
                <button type="button" className="help-center-tour" onClick={() => onStartTour(selected.tourId!)}>Iniciar orientação na tela <span>→</span></button>
              )}
            </article>
          ) : (
            <>
              <div className="help-center-results"><strong>{filtered.length} {filtered.length === 1 ? "guia encontrado" : "guias encontrados"}</strong><span>Selecione um assunto para consultar as instruções.</span></div>
              <div className="help-center-grid">
                {filtered.map((article) => (
                  <button type="button" key={article.id} className="help-center-card" onClick={() => setSelectedId(article.id)}>
                    <span className="help-center-card-category">{article.category}</span>
                    <strong>{article.title}</strong>
                    <span className="help-center-card-description">{article.description}</span>
                    <span className="help-center-card-footer">{article.audience.join(" · ")} <b>→</b></span>
                  </button>
                ))}
                {!filtered.length && <div className="help-center-empty">Nenhum guia corresponde à busca. Tente outro termo ou remova o filtro de perfil.</div>}
              </div>
            </>
          )}
        </div>
        <footer className="help-center-footer"><span>Conteúdo operacional · RSBUILD Finance</span><span>As ações permanecem sujeitas às permissões do seu perfil.</span></footer>
      </section>
    </div>
  );
}
