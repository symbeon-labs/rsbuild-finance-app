import assert from "node:assert/strict";
import test from "node:test";
import { pricingSignal } from "../lib/pricing-divergence";
test("sem custo não inventa divergência", () => assert.equal(pricingSignal(1000, null), "sem_custo"));
test("abaixo do custo sinaliza", () => assert.equal(pricingSignal(900, 1000), "abaixo_do_custo"));
test("margem baixa sinaliza", () => assert.equal(pricingSignal(1100, 1000, 20), "margem_baixa"));
test("margem ok", () => assert.equal(pricingSignal(2000, 1000, 20), "ok"));
import { fetchOmieProducts } from "../lib/omie/title-sync";
test("produtos Omie mapeia código, descrição e preço em centavos", async () => {
  const rows = await fetchOmieProducts({ appKey: "k", appSecret: "s" } as never, {
    fetchImpl: (async () => new Response(JSON.stringify({
      total_de_paginas: 1,
      produto_servico_cadastro: [{ codigo: "P1", descricao: "Açaí 10L", valor_unitario: 123.45, unidade: "UN", ncm: "2106", ean: "789", codigo_familia: 12, descricao_familia: "Açaí" }, { codigo: "P2", descricao: "Sem família", valor_unitario: 1, codigo_familia: 0 }, { descricao: "sem código" }],
    }), { status: 200, headers: { "Content-Type": "application/json" } })) as never,
    sleep: async () => {},
  });
  assert.deepEqual(rows, [{ omie_code: "P1", description: "Açaí 10L", unit_price_minor: 12345, unit: "UN", ncm: "2106", ean: "789", family_code: "12", family_name: "Açaí" }, { omie_code: "P2", description: "Sem família", unit_price_minor: 100, unit: null, ncm: null, ean: null, family_code: null, family_name: null }]);
});
import { fetchOmieProductsPage } from "../lib/omie/title-sync";
test("produtos em blocos: uma página por chamada com total", async () => {
  const calls: number[] = [];
  const result = await fetchOmieProductsPage({ appKey: "k", appSecret: "s" } as never, 2, {
    fetchImpl: (async (_url: string, init: { body: string }) => {
      calls.push(JSON.parse(init.body).param[0].pagina);
      return new Response(JSON.stringify({ total_de_paginas: 7, total_de_registros: 650, produto_servico_cadastro: [{ codigo: "P2", descricao: "Polpa", valor_unitario: 10 }] }), { status: 200, headers: { "Content-Type": "application/json" } });
    }) as never,
    sleep: async () => {},
  });
  assert.deepEqual(calls, [2]);
  assert.equal(result.totalPages, 7);
  assert.equal(result.totalRecords, 650);
  assert.equal(result.rows.length, 1);
});

import { fetchOmieProductCostsPage } from "../lib/omie/title-sync";
test("custo Omie: nCMC e última compra em centavos, zero vira null", async () => {
  const result = await fetchOmieProductCostsPage({ appKey: "k", appSecret: "s" } as never, 1, "22/12/2026", {
    fetchImpl: (async (_u: string, init: { body: string }) => {
      const body = JSON.parse(init.body);
      assert.equal(body.call, "ListarPosEstoque");
      assert.equal(body.param[0].cExibeTodos, "S");
      return new Response(JSON.stringify({ nTotPaginas: 3, nTotRegistros: 250, produtos: [
        { cCodigo: "P1", nCMC: 12.345, nPrecoUltComp: 11.1, nSaldo: 5 },
        { cCodigo: "P2", nCMC: 0, nPrecoUltComp: 0, nSaldo: 0 },
      ] }), { status: 200, headers: { "Content-Type": "application/json" } });
    }) as never, sleep: async () => {},
  });
  assert.equal(result.totalPages, 3);
  assert.deepEqual(result.rows, [
    { omie_code: "P1", cost_cmc_minor: 1235, last_purchase_minor: 1110, stock_balance: 5 },
    { omie_code: "P2", cost_cmc_minor: null, last_purchase_minor: null, stock_balance: 0 },
  ]);
});
