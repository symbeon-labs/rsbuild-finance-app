import assert from "node:assert/strict";
import test from "node:test";
import { searchPlatformResources } from "../lib/resource-search";

const all = { finance: true, reconciliation: true, logistics: true, audit: true };

test("busca natural encontra o recurso certo", () => {
  assert.equal(searchPlatformResources("quero baixar um título", all)[0]?.section, "conciliacao");
  assert.equal(searchPlatformResources("importar extrato do banco", all)[0]?.title.includes("extrato"), true);
  assert.equal(searchPlatformResources("ver o saldo do caixa", all)[0]?.section, "visao-geral");
  assert.equal(searchPlatformResources("sincronizar títulos do Omie", all)[0]?.section, "integracao-omie");
});

test("busca respeita módulos habilitados", () => {
  const financeOnly = { finance: true, reconciliation: false, logistics: false, audit: false };
  assert.equal(searchPlatformResources("baixar título", financeOnly).length, 0);
});
