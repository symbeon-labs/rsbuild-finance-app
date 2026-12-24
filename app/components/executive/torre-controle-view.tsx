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

export function TorreControleView(props: TorreControleViewProps) {
  const ctx = useTorreControle(props);
  const { hasSprintZone = false, onNavigateToTab } = props;

  return (
    <div className="torre-control-center">
      <TorreHeader ctx={ctx} hasSprintZone={hasSprintZone} onNavigateToTab={onNavigateToTab} />
      <TorreRubi ctx={ctx} />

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
