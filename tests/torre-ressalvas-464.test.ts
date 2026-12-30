import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { accountDisplayLabel } from "../lib/account-display";
import { summarizeBankMovementsByAccount } from "../lib/executive-bank-distribution";

const siblings = [
  { institution: "Itaú Unibanco", bank_code: "341", branch_id: "7421", external_reference: "99425-7" },
  { institution: "Banco Safra", bank_code: "422", branch_id: "00800", external_reference: "588764-1" },
  { institution: "Bradesco", bank_code: "237", branch_id: null, external_reference: "31792" }
];

test("conta OFX concatenada ganha agência/conta da irmã mapeada, sem zeros de preenchimento", () => {
  assert.equal(
    accountDisplayLabel("Itaú Unibanco", { bank_code: "0341", branch_id: null, external_reference: "7421994257" }, siblings),
    "Itaú Unibanco · ag. 7421 · conta 99425-7"
  );
  assert.equal(
    accountDisplayLabel("Banco Safra", { bank_code: "422", branch_id: null, external_reference: "00085887641" }, siblings),
    "Banco Safra · ag. 00800 · conta 588764-1"
  );
  // Sem irmã que prove a separação, nada é inventado.
  assert.equal(
    accountDisplayLabel("Bradesco", { bank_code: "237", branch_id: null, external_reference: "31792" }, siblings),
    "Bradesco · conta 31792"
  );
});

test("Bradesco 4 e Itaú 58 não trocam de rótulo", () => {
  const records = [
    ...Array.from({ length: 58 }, () => ({ accountId: "itau-99425", bankName: "Itaú Unibanco", accountLabel: "Itaú Unibanco · ag. 7421 · conta 99425-7", amount: 10, direction: "entrada" })),
    ...Array.from({ length: 4 }, () => ({ accountId: "bradesco", bankName: "Bradesco", accountLabel: "Bradesco · conta 31792", amount: 10, direction: "entrada" }))
  ];
  const summary = summarizeBankMovementsByAccount(records);
  assert.equal(summary.items.find((item) => item.bank === "Bradesco")?.count, 4);
  assert.equal(summary.items.find((item) => item.bank === "Itaú Unibanco")?.count, 58);
});

test("participações inteiras somam 100 pelo maior resto", () => {
  const summary = summarizeBankMovementsByAccount([
    { accountId: "a", amount: 335, direction: "entrada" },
    { accountId: "b", amount: 335, direction: "entrada" },
    { accountId: "c", amount: 330, direction: "entrada" }
  ]);
  assert.equal(summary.items.reduce((sum, item) => sum + item.sharePercent, 0), 100);
  assert.deepEqual(summary.items.map((item) => item.sharePercent).sort((x, y) => y - x), [34, 33, 33]);
});

test("limpar filtro de conta remove ?account= da URL", () => {
  const view = readFileSync("app/components/finance/movimentacoes-view.tsx", "utf8");
  const hook = readFileSync("app/workspaces/operational/use-operational-workspace.ts", "utf8");
  assert.match(view, /onClearAccount\?\.\(\)/);
  // Regressão prova #466: o botão "Limpar filtros" também remove da URL,
  // não só o chip da conta — senão recarregar refiltra pela conta.
  const clearFilters = view.match(/function clearFilters\(\) \{([\s\S]*?)\n  \}/)?.[1] ?? "";
  assert.match(clearFilters, /onClearAccount\?\.\(\)/);
  assert.match(clearFilters, /setAccountId\(undefined\)/);
  assert.match(hook, /function clearAccountFilter\(\) \{\s*router\.replace\(`\/\?organizationId=/);
  assert.doesNotMatch(hook.match(/function clearAccountFilter\(\) \{[^}]+\}/)?.[0] ?? "", /account=/);
});

test("Torre: contas primeiro, Ação imediata depois, Indicadores sem duplicar", () => {
  const view = readFileSync("app/components/executive/torre-controle-view.tsx", "utf8");
  const contas = view.indexOf("<TorreMovimentacoesPorConta");
  const acao = view.indexOf("<TorreAcaoImediata");
  const abas = view.indexOf("Seções da Torre de Controle");
  assert.ok(contas > -1 && acao > contas && abas > acao);
  const estrategia = readFileSync("app/components/executive/torre-controle/tab-estrategia.tsx", "utf8");
  assert.doesNotMatch(estrategia, /Entradas importadas|Saldo calculado|Indicador experimental|Ação imediata/);
  assert.doesNotMatch(estrategia, /Correspondências bancárias/, "correspondência já vive na Ação/KPI, sem duplicar na aba");
  const controladoria = readFileSync("app/components/executive/torre-controle/tab-controladoria.tsx", "utf8");
  assert.match(controladoria, /<details[\s\S]*Indicador experimental[\s\S]*pesos provisórios/);
});

test("movimentações por conta têm barrinha proporcional entradas × saídas", () => {
  const view = readFileSync("app/components/executive/torre-controle/movimentacoes-por-conta.tsx", "utf8");
  assert.match(view, /Barrinha de/);
  assert.match(view, /comprimento proporcional ao volume da maior conta/);
  assert.match(view, /bar\(item\.incoming, item\.outgoing, item\.label\)/);
  assert.match(view, /bar\(incoming, outgoing, "Total"\)/);
  assert.doesNotMatch(view, /transition|animation/);
});
