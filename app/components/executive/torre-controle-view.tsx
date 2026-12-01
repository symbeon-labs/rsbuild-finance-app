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

export function TorreControleView(props: TorreControleViewProps) {
  const ctx = useTorreControle(props);
  const { hasSprintZone = false, onNavigateToTab } = props;

  return (
    <div className="torre-control-center">
      <TorreHeader ctx={ctx} hasSprintZone={hasSprintZone} onNavigateToTab={onNavigateToTab} />

      {ctx.activeSubTab === "estrategia" && <TorreEstrategiaTab ctx={ctx} />}
      {ctx.activeSubTab === "fluxo" && <TorreFluxoTab ctx={ctx} />}
      {ctx.activeSubTab === "controladoria" && <TorreControladoriaTab ctx={ctx} />}
      {ctx.activeSubTab === "sincronizacao" && <TorreSincronizacaoTab ctx={ctx} />}
      {ctx.activeSubTab === "dre" && <TorreDreTab ctx={ctx} />}

      <div className="inline-note torre-governance-footnote">
        <strong>Diretriz de governança:</strong> os resultados exibidos são cálculos auxiliares sobre os registros disponíveis nesta
        sessão. Não substituem revisão profissional, revisão especializada ou integração com sistemas de origem.
      </div>
    </div>
  );
}
