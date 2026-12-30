"use client";

import {
  TorreControleViewProps,
  useTorreControle,
  TorreContext
} from "./torre-controle";
import { TorreHeader } from "./torre-controle/header";
import { TorreEstrategiaTab } from "./torre-controle/tab-estrategia";
import { TorreFluxoTab } from "./torre-controle/tab-fluxo";
import { TorreControladoriaTab } from "./torre-controle/tab-controladoria";
import { TorreSincronizacaoTab } from "./torre-controle/tab-sincronizacao";
import { TorreDreTab } from "./torre-controle/tab-dre";
import { TorreRubi } from "./torre-controle/rubi-torre";
import { TorreMovimentacoesPorConta } from "./torre-controle/movimentacoes-por-conta";
import { TorreAcaoImediata } from "./torre-controle/acao-imediata";
import { TorreSinteseGovernanca } from "./torre-controle/sintese-governanca";
import { TorreLiquidezCompacta } from "./torre-controle/liquidez-compacta";
import { MonthlyInterestPanel } from "@/app/components/finance/conciliacao/monthly-interest-panel";
import type { TorreSubTab } from "./torre-controle/types";

const TORRE_TABS: { id: TorreSubTab; label: string }[] = [
  { id: "estrategia", label: "Operação" },
  { id: "fluxo", label: "Caixa 7–60d" },
  { id: "controladoria", label: "Controladoria" },
  { id: "sincronizacao", label: "Documentos e Omie" },
  { id: "dre", label: "Resultado" }
];

export function TorreControleView(props: TorreControleViewProps) {
  const ctx = useTorreControle(props);
  const { hasSprintZone = false, onNavigateToTab } = props;

  return (
    <div className="torre-control-center">
      <TorreHeader ctx={ctx} hasSprintZone={hasSprintZone} onNavigateToTab={onNavigateToTab} />

      {/* Ordem de leitura da Torre (JX, 29–30/12/2026): contas com
          barrinha → liquidez compacta honesta → Ação imediata → Síntese
          de Governança → estado/KPIs/Rubi → Juros por mês → abas. */}
      <TorreMovimentacoesPorConta ctx={ctx} />
      <TorreLiquidezCompacta />
      <TorreAcaoImediata ctx={ctx} />
      <TorreSinteseGovernanca ctx={ctx} />
      <TorreRubi ctx={ctx} />

      {/* Juros por mês: casa executiva na Torre, mesma agregação da mesa
          (#453) sem duplicar indicador — clique leva à Conciliação. */}
      <MonthlyInterestPanel
        titles={ctx.titles}
        onSelectMonth={() => onNavigateToTab("conciliacao")}
      />

      {/* Abas simples no lugar dos núcleos orbitais. */}
      <nav aria-label="Seções da Torre de Controle" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {TORRE_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            aria-pressed={ctx.activeSubTab === tab.id}
            className={ctx.activeSubTab === tab.id ? "primary-button" : "secondary-button"}
            onClick={() => ctx.setActiveSubTab(tab.id)}
            style={{ minHeight: 44 }}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {ctx.activeSubTab === "estrategia" && <TorreEstrategiaTab ctx={ctx} />}
      {ctx.activeSubTab === "fluxo" && <TorreFluxoTab ctx={ctx} />}
      {ctx.activeSubTab === "controladoria" && <TorreControladoriaTab ctx={ctx} />}
      {ctx.activeSubTab === "sincronizacao" && <TorreSincronizacaoTab ctx={ctx} />}
      {ctx.activeSubTab === "dre" && <TorreDreTab ctx={ctx} />}

      <p className="torre-governance-footnote">
        Cálculos auxiliares da sessão — não substituem revisão profissional.
      </p>
    </div>
  );
}
