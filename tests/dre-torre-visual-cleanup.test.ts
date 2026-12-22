import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Onda 1 Brandbook residual: DRE + Torre (Central de Controle).
// Garante copy budget, iconografia oficial e tokens — sem tocar dados/fluxo.
const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

const torreFiles = [
  "app/components/executive/torre-controle-view.tsx",
  "app/components/executive/torre-controle/header.tsx",
  "app/components/executive/torre-controle/tab-estrategia.tsx",
  "app/components/executive/torre-controle/tab-fluxo.tsx",
  "app/components/executive/torre-controle/tab-controladoria.tsx",
  "app/components/executive/torre-controle/tab-sincronizacao.tsx",
];
const dreFiles = [
  "app/components/finance/relatorios-dre-view.tsx",
  "app/components/finance/dre-data-studio-import.tsx",
];

test("DRE e Torre nao usam emoji como icone de UI", () => {
  const emoji = /[\u{1F000}-\u{1FAFF}⚖⚠⛔🛡🔒]/u;
  for (const file of [...torreFiles, ...dreFiles]) {
    assert.doesNotMatch(read(file), emoji, file);
  }
});

test("DRE: escopo vira chip + criterios sob demanda, sem painel antes dos KPIs", () => {
  const dre = read(dreFiles[0]);
  assert.match(dre, /dre-scope-chip/);
  assert.match(dre, /Base de caixa/);
  assert.match(dre, /aria-expanded=\{showCriteria\}/);
  assert.doesNotMatch(dre, /ESCOPO DO RELATÓRIO/);
  assert.doesNotMatch(dre, /className="panel dre-criteria"/);
  // ordem da dobra: toolbar antes da grade de KPIs
  assert.ok(dre.indexOf("dre-toolbar") < dre.indexOf("dre-kpi-grid"));
  assert.match(dre, /role="status"/);
});

test("Torre: sem rotulo duplicado, sem repetir empresa, rodape curto", () => {
  const header = read(torreFiles[1]);
  assert.doesNotMatch(header, /AMBIENTE DE DECISÃO/);
  assert.doesNotMatch(header, /companyName/);
  assert.match(header, /torre-icon-button/); // Omie: icone carrega a funcao
  assert.match(header, /aria-label=\{omieStatus/);
  const view = read(torreFiles[0]);
  assert.match(view, /Cálculos auxiliares da sessão/);
  assert.doesNotMatch(view, /Diretriz de governança/);
});

test("CSS DRE/Torre usa tokens e KPI mobile em 2 colunas", () => {
  const css = read("app/globals.css");
  const dreBlock = css.slice(css.indexOf(".dre-toolbar"), css.indexOf(".dre-import-panel"));
  assert.doesNotMatch(dreBlock, /#[0-9A-Fa-f]{6}/);
  assert.match(css, /\.torre-control-center \.torre-metric-grid \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/);
  assert.match(css, /\.dre-period-control \.filter-select \{ min-height:44px; \}/);
});
