import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { torreGauges } from "../lib/torre-rubi";

const read = (path: string) => readFileSync(path, "utf8");

test("liquidez compacta honesta: período não vira caixa livre nem zero grande", () => {
  const liquidez = read("app/components/executive/torre-controle/liquidez-compacta.tsx");
  assert.match(liquidez, /não é caixa livre/);
  assert.match(liquidez, /sem saldo atual/);
  assert.doesNotMatch(liquidez, /formatCurrency|R\\$ 0|0%/);
  const estrategia = read("app/components/executive/torre-controle/tab-estrategia.tsx");
  assert.doesNotMatch(estrategia, /Liquidez do caixa|Caixa Livre|liquidityClassification/);
  const hook = read("app/components/executive/torre-controle/use-torre-controle.ts");
  assert.doesNotMatch(hook, /liquidityClassification|currentBalance: totals\.balance/);
  assert.match(hook, /currentBalance: 0/);
  assert.match(hook, /não é saldo atual nem caixa livre/);
});

test("Caixa 7–60d lê resultado da janela, sem saldo projetado inventado", () => {
  const fluxo = read("app/components/executive/torre-controle/tab-fluxo.tsx");
  assert.match(fluxo, /Resultado previsto da janela/);
  assert.match(fluxo, /sem saldo atual/);
  assert.doesNotMatch(fluxo, /Saldo Projetado|Liquidez preservada|Saldo negativo|DÉFICIT|SUPERÁVIT/);
  assert.match(fluxo, /minmax\(min\(100%, 220px\), 1fr\)/);
});

test("KPI de movimentos não repete saldo do período das contas", () => {
  const gauges = torreGauges({
    movementsCount: 2469, pendingReviewCount: 2052, periodBalance: -8155.36,
    titlesOpenCount: 1842, titlesRegistryCount: 6938, readyToSettleCount: 0,
    readyToSettleAmount: 0, attentionCount: 733, proofsPendingCount: 0,
    ordersCount: 0, totalBoxes: 0
  });
  assert.ok(!JSON.stringify(gauges).includes("8.155"), "saldo do período só nas contas");
});

test("abas sem duplicação nem zeros grandes; experimental recolhido", () => {
  const estrategia = read("app/components/executive/torre-controle/tab-estrategia.tsx");
  assert.doesNotMatch(estrategia, /Correspondências bancárias/);
  assert.match(estrategia, /Sem evidências de entrega/);
  const controladoria = read("app/components/executive/torre-controle/tab-controladoria.tsx");
  assert.match(controladoria, /<details[\s\S]*Indicador experimental/);
  assert.match(controladoria, /filter\(\(item\) => item\.count > 0\)/);
  assert.match(controladoria, /Nenhuma exceção registrada/);
  const sync = read("app/components/executive/torre-controle/tab-sincronizacao.tsx");
  assert.doesNotMatch(sync, /Evidências para revisar|Baixas bancárias|Resultado de Caixa/);
  assert.match(sync, /pastas mês → banco/);
  const dre = read("app/components/executive/torre-controle/tab-dre.tsx");
  assert.match(dre, /embedded/);
});
