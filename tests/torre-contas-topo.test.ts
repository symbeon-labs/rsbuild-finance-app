import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  categoryLabel,
  countUncategorized,
  isUncategorizedCategory,
  UNCATEGORIZED_LABEL
} from "../lib/category-label";

const read = (path: string) => readFileSync(path, "utf8");

test("categoria: vazio e Não classificado são o mesmo estado (fonte única)", () => {
  assert.equal(UNCATEGORIZED_LABEL, "Não classificado");
  for (const value of ["", "  ", null, undefined, "Não classificado", "nao classificado", "Sem categoria"]) {
    assert.equal(isUncategorizedCategory(value), true, String(value));
    assert.equal(categoryLabel(value), "Não classificado");
  }
  assert.equal(isUncategorizedCategory("Compras"), false);
  assert.equal(categoryLabel(" Compras "), "Compras");
  // Forma real do operacional: 2.469 movimentos, todos "Não classificado",
  // nenhum vazio — Resultado não pode mais dizer "0 sem categoria".
  const records = Array.from({ length: 2469 }, () => ({ category: "Não classificado" }));
  assert.equal(countUncategorized(records), 2469);
});

test("Resultado e Lançamentos leem a mesma fonte de categoria", () => {
  const dre = read("app/components/finance/relatorios-dre-view.tsx");
  assert.match(dre, /categoryLabel\(r\.category\)/);
  assert.match(dre, /countUncategorized\(rows\)/);
  assert.doesNotMatch(dre, /sem categoria/);
  const lancamentos = read("app/components/finance/movimentacoes-view.tsx");
  assert.match(lancamentos, /countUncategorized\(records\)/);
  assert.match(lancamentos, /isUncategorizedCategory\(record\.category\)/);
});

test("Torre: movimentações por conta é o primeiro dado, depois KPIs, Juros e abas", () => {
  const view = read("app/components/executive/torre-controle-view.tsx");
  const header = view.indexOf("<TorreHeader");
  const contas = view.indexOf("<TorreMovimentacoesPorConta");
  const rubi = view.indexOf("<TorreRubi");
  const juros = view.indexOf("<MonthlyInterestPanel");
  const abas = view.indexOf("Seções da Torre de Controle");
  assert.ok(header >= 0 && contas > header, "contas logo após cabeçalho/trilha");
  assert.ok(rubi > contas, "KPIs/Rubi depois das contas");
  assert.ok(juros > rubi, "Juros por mês depois dos KPIs");
  assert.ok(abas > juros, "abas depois de Juros");

  // Sem duplicar: o bloco enterrado saiu da aba Operação.
  const operacao = read("app/components/executive/torre-controle/tab-estrategia.tsx");
  assert.doesNotMatch(operacao, /<h2>Movimentações por conta<\/h2>/);

  // Rubi discreta abaixo dos KPIs, sem ocupar o topo executivo.
  const rubiTorre = read("app/components/executive/torre-controle/rubi-torre.tsx");
  assert.ok(
    rubiTorre.indexOf("VISÃO DA DIRETORIA") < rubiTorre.indexOf(">Rubi</strong>"),
    "KPIs antes da linha da Rubi"
  );
});

test("clique na conta abre Lançamentos filtrado pela conta", () => {
  const bloco = read("app/components/executive/torre-controle/movimentacoes-por-conta.tsx");
  assert.match(bloco, /onNavigateToTab\("movimentacoes", item\.accountId \?\? undefined\)/);
  assert.match(bloco, /Ver lançamentos/);
  const workspace = read("app/workspaces/operational-workspace.tsx");
  assert.match(workspace, /initialAccountId=\{accountIdFromUrl\}/);
  const hook = read("app/workspaces/operational/use-operational-workspace.ts");
  assert.match(hook, /searchParams\.get\("account"\)/);
  assert.match(hook, /&account=\$\{encodeURIComponent\(accountId\)\}/);
  const lancamentos = read("app/components/finance/movimentacoes-view.tsx");
  assert.match(lancamentos, /record\.accountId === accountId/);
});
