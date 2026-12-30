import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(path, "utf8");

test("ordem da Torre: contas → liquidez → ação → síntese → KPI/Rubi → Juros → abas", () => {
  const view = read("app/components/executive/torre-controle-view.tsx");
  const order = [
    "<TorreMovimentacoesPorConta",
    "<TorreLiquidezCompacta",
    "<TorreAcaoImediata",
    "<TorreSinteseGovernanca",
    "<TorreRubi",
    "<MonthlyInterestPanel",
    "{TORRE_TABS.map"
  ].map((token) => view.indexOf(token));
  assert.ok(order.every((index) => index >= 0), "todos os blocos presentes");
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "ordem de leitura preservada");
});

test("síntese fora da aba Operação, compacta, acessível e sem atalhos duplicados", () => {
  const estrategia = read("app/components/executive/torre-controle/tab-estrategia.tsx");
  assert.ok(!estrategia.includes("Síntese de Governança"), "síntese não fica enterrada na aba");
  const sintese = read("app/components/executive/torre-controle/sintese-governanca.tsx");
  assert.ok(sintese.includes('aria-labelledby="torre-sintese-governanca-titulo"'));
  assert.ok(sintese.includes("minmax(min(100%, 240px), 1fr)"), "grade não estoura no celular");
  assert.ok(!sintese.includes("onNavigateToTab"), "sem atalhos que a Ação imediata já oferece");
  assert.ok(!sintese.includes("healthScore"), "índice experimental fora da frente");
});

test("leitura do cenário não duplica contas nem expõe índice experimental", () => {
  const hook = read("app/components/executive/torre-controle/use-torre-controle.ts");
  assert.ok(!hook.includes("índice calculado"), "sem índice na síntese");
  assert.ok(!hook.includes("Faixa experimental"), "sem faixa experimental na frente");
  assert.ok(!hook.includes("em entradas e saldo líquido"), "sem repetir entradas/saldo das contas");
  assert.ok(hook.includes("Indicador experimental (pesos provisórios, não é KPI oficial)"));
});
