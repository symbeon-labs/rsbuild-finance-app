import assert from "node:assert/strict";
import test from "node:test";
import { mapOmieTitle, omieDateToIso } from "../lib/omie/title-sync";

test("mapeia título Omie aberto para a tabela interna", () => {
  const row = mapOmieTitle("org-1", "payable", {
    codigo_lancamento_omie: 123,
    codigo_cliente_fornecedor: 45,
    numero_documento: "NF-9",
    data_vencimento: "31/12/2026",
    data_emissao: "01/12/2026",
    valor_documento: 1416.3,
    status_titulo: "A VENCER",
    codigo_categoria: "2.01",
    id_conta_corrente: 777,
  }, new Map([[45, "Fornecedor Exemplo"]]));
  assert.equal(row?.deduplication_key, "omie:payable:123");
  assert.equal(row?.source_system, "omie_api");
  assert.equal(row?.amount_minor, 141630);
  assert.equal(row?.due_date, "2026-12-31");
  assert.equal(row?.status, "open");
  assert.equal(row?.counterparty_name, "Fornecedor Exemplo");
});

test("parcial e inválidos", () => {
  assert.equal(omieDateToIso("2026-12-31"), null);
  const row = mapOmieTitle("org-1", "receivable", {
    codigo_lancamento_omie: 9, data_vencimento: "10/01/2027",
    valor_documento: 10, status_titulo: "PAGTO PARCIAL",
  }, new Map());
  assert.equal(row?.status, "parcial");
  assert.equal(mapOmieTitle("org-1", "receivable", { valor_documento: 10 }, new Map()), null);
});

import { fetchOpenOmieTitles } from "../lib/omie/title-sync";

const CREDENTIALS = { appKey: "app-key-teste", appSecret: "app-secret-teste" };

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

test("consulta contraparte pelos códigos dos títulos e saldo parcial em ListarMovimentos", async () => {
  const calls: Array<{ call: string; param: Array<Record<string, unknown>> }> = [];
  const fetchImpl = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { call: string; param: Array<Record<string, unknown>> };
    calls.push(body);
    if (body.call === "ListarContasReceber") {
      return jsonResponse({
        total_de_registros: 2,
        total_de_paginas: 1,
        conta_receber_cadastro: [
          {
            codigo_lancamento_omie: 9001,
            codigo_cliente_fornecedor: 9204829021,
            numero_documento: "00022431",
            data_vencimento: "10/01/2027",
            data_emissao: "01/12/2026",
            valor_documento: 538.17,
            status_titulo: "PAGTO PARCIAL",
            codigo_categoria: "1.01",
            id_conta_corrente: 777,
          },
          {
            codigo_lancamento_omie: 9002,
            codigo_cliente_fornecedor: 9204829021,
            numero_documento: "00022432",
            data_vencimento: "11/01/2027",
            valor_documento: 100,
            status_titulo: "A VENCER",
            codigo_categoria: "1.01",
            id_conta_corrente: 777,
          },
        ],
      });
    }
    if (body.call === "ListarClientes") {
      assert.deepEqual(body.param[0].clientesPorCodigo, [{ codigo_cliente_omie: 9204829021 }]);
      return jsonResponse({
        clientes_cadastro: [{
          codigo_cliente_omie: 9204829021,
          razao_social: "Cliente Fora Das Primeiras Páginas Ltda",
          cnpj_cpf: "12.345.678/0001-90",
        }],
      });
    }
    if (body.call === "ListarMovimentos") {
      assert.equal(body.param[0].nCodTitulo, 9001);
      assert.equal(body.param[0].cNatureza, "R");
      assert.equal(body.param[0].cTpLancamento, "CR");
      return jsonResponse({
        movimentos: [{
          detalhes: { nCodTitulo: 9001, cNatureza: "R", cStatus: "PAGTO_PARCIAL" },
          resumo: { cLiquidado: "N", nValPago: 200, nValAberto: 338.17 },
        }],
      });
    }
    throw new Error(`chamada inesperada ${body.call}`);
  };

  const result = await fetchOpenOmieTitles(
    CREDENTIALS,
    "org-1",
    "receivable",
    new Map(),
    fetchImpl,
    {
      counterpartyDocs: new Map(),
      categoryNames: new Map([["1.01", "Receita"]]),
      accountNames: new Map([[777, "Itaú Unibanco · 341"]]),
      counterpartyLookupAttempted: new Set(),
      titleBalances: new Map(),
    }
  );

  assert.deepEqual(calls.map((c) => c.call), ["ListarContasReceber", "ListarClientes", "ListarMovimentos"]);
  assert.equal(result.rows[0].counterparty_name, "Cliente Fora Das Primeiras Páginas Ltda");
  assert.equal(result.rows[0].counterparty_doc, "12.345.678/0001-90");
  assert.equal(result.rows[0].paid_amount_minor, 20000);
  assert.equal(result.rows[0].balance_minor, 33817);
  assert.equal(result.rows[1].paid_amount_minor, 0);
  assert.equal(result.rows[1].balance_minor, 10000);
  assert.deepEqual(result.coverage, {
    counterpartyCodes: 1,
    counterpartyNamesResolved: 1,
    counterpartyDocsResolved: 1,
    counterpartyNamesUnresolved: 0,
    partialTitles: 1,
    partialBalancesResolved: 1,
  });
});

test("contraparte identificada pelo nome fantasia, razão social como fallback", async () => {
  const fetchImpl = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { call: string };
    if (body.call === "ListarContasPagar") {
      return jsonResponse({
        total_de_registros: 2,
        total_de_paginas: 1,
        conta_pagar_cadastro: [
          {
            codigo_lancamento_omie: 8001,
            codigo_cliente_fornecedor: 61,
            data_vencimento: "10/01/2027",
            valor_documento: 100,
            status_titulo: "A VENCER",
          },
          {
            codigo_lancamento_omie: 8002,
            codigo_cliente_fornecedor: 62,
            data_vencimento: "10/01/2027",
            valor_documento: 200,
            status_titulo: "A VENCER",
          },
        ],
      });
    }
    if (body.call === "ListarClientes") {
      return jsonResponse({
        clientes_cadastro: [
          {
            codigo_cliente_omie: 61,
            razao_social: "Masion das Tortas Comercio de Alimentos Ltda",
            nome_fantasia: "Masion Tortas",
            cnpj_cpf: "111",
          },
          {
            codigo_cliente_omie: 62,
            razao_social: "Fornecedor Sem Fantasia Ltda",
            nome_fantasia: "",
            cnpj_cpf: "222",
          },
        ],
      });
    }
    throw new Error(`chamada inesperada ${body.call}`);
  };

  const result = await fetchOpenOmieTitles(CREDENTIALS, "org-1", "payable", new Map(), fetchImpl, {
    counterpartyDocs: new Map(),
    categoryNames: new Map(),
    accountNames: new Map(),
    counterpartyLookupAttempted: new Set(),
    titleBalances: new Map(),
  });

  // Exibição pelo nome fantasia, razão social guardada ao lado (2026-12-29).
  assert.equal(result.rows[0].counterparty_name, "Masion Tortas");
  assert.equal(result.rows[0].counterparty_legal_name, "Masion das Tortas Comercio de Alimentos Ltda");
  // Fantasia vazia: exibição cai para a razão, que também fica guardada.
  assert.equal(result.rows[1].counterparty_name, "Fornecedor Sem Fantasia Ltda");
  assert.equal(result.rows[1].counterparty_legal_name, "Fornecedor Sem Fantasia Ltda");
});

test("saldo parcial sem resumo autoritativo falha em vez de persistir saldo cheio", async () => {
  const fetchImpl = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { call: string };
    if (body.call === "ListarContasPagar") {
      return jsonResponse({
        total_de_registros: 1,
        total_de_paginas: 1,
        conta_pagar_cadastro: [{
          codigo_lancamento_omie: 7001,
          codigo_cliente_fornecedor: 55,
          data_vencimento: "10/01/2027",
          valor_documento: 250,
          status_titulo: "PAGTO PARCIAL",
        }],
      });
    }
    if (body.call === "ListarClientes") {
      return jsonResponse({ clientes_cadastro: [{ codigo_cliente_omie: 55, razao_social: "Fornecedor", cnpj_cpf: "123" }] });
    }
    if (body.call === "ListarMovimentos") return jsonResponse({ movimentos: [] });
    throw new Error(`chamada inesperada ${body.call}`);
  };

  await assert.rejects(
    () => fetchOpenOmieTitles(CREDENTIALS, "org-1", "payable", new Map(), fetchImpl, {
      counterpartyDocs: new Map(),
      categoryNames: new Map(),
      accountNames: new Map(),
      counterpartyLookupAttempted: new Set(),
      titleBalances: new Map(),
    }),
    (error: unknown) => {
      assert.equal((error as { code?: string }).code, "omie_partial_balance_unresolved");
      return true;
    }
  );
});

import { preserveLocalTitleState } from "../lib/omie/title-sync";

test("sincronização preserva baixa local e contraparte já resolvida", () => {
  const row = mapOmieTitle("org-1", "receivable", {
    codigo_lancamento_omie: 9755367437,
    codigo_cliente_fornecedor: 123,
    numero_documento: "00056932",
    data_vencimento: "18/12/2026",
    valor_documento: 329.22,
    status_titulo: "ATRASADO",
  }, new Map());
  assert.ok(row);
  const [preserved] = preserveLocalTitleState("receivable", [row], [{
    deduplication_key: row.deduplication_key,
    paid_amount_minor: 27756,
    balance_minor: 5166,
    counterparty_name: "MASION DAS TORTAS COMERCIO DE ALIMENTOS LTDA",
    counterparty_legal_name: "MASION DAS TORTAS COMERCIO DE ALIMENTOS LTDA",
    counterparty_doc: "12.345.678/0001-90",
  }]);
  assert.equal(preserved.counterparty_name, "MASION DAS TORTAS COMERCIO DE ALIMENTOS LTDA");
  assert.equal(preserved.counterparty_legal_name, "MASION DAS TORTAS COMERCIO DE ALIMENTOS LTDA");
  assert.equal(preserved.counterparty_doc, "12.345.678/0001-90");
  assert.equal(preserved.paid_amount_minor, 27756);
  assert.equal(preserved.balance_minor, 5166);
  assert.equal(preserved.status, "parcial");
});

test("sincronização incremental lê só incluídos/alterados e fecha pagos/cancelados", async () => {
  const calls: Array<{ call: string; param: Record<string, unknown> }> = [];
  const fetchImpl = async (_url: string, init: { body: string }) => {
    const body = JSON.parse(init.body) as { call: string; param: Array<Record<string, unknown>> };
    calls.push({ call: body.call, param: body.param[0] });
    let payload: Record<string, unknown> = {};
    if (body.call === "ListarContasReceber") {
      payload = {
        total_de_registros: 3,
        total_de_paginas: 1,
        conta_receber_cadastro: [
          {
            codigo_lancamento_omie: 111,
            codigo_cliente_fornecedor: 222,
            numero_documento: "0001",
            data_vencimento: "20/12/2026",
            valor_documento: 100,
            status_titulo: "RECEBIDO",
          },
          {
            codigo_lancamento_omie: 111,
            codigo_cliente_fornecedor: 222,
            numero_documento: "0001",
            data_vencimento: "20/12/2026",
            valor_documento: 100,
            status_titulo: "RECEBIDO",
          },
          {
            codigo_lancamento_omie: 112,
            codigo_cliente_fornecedor: 222,
            numero_documento: "0002",
            data_vencimento: "21/12/2026",
            valor_documento: 50,
            status_titulo: "CANCELADO",
          },
        ],
      };
    } else if (body.call === "ListarClientes") {
      payload = {
        clientes_cadastro: [{
          codigo_cliente_omie: 222,
          razao_social: "CLIENTE ALTERADO LTDA",
          cnpj_cpf: "12.345.678/0001-90",
        }],
      };
    }
    return { ok: true, status: 200, json: async () => payload };
  };

  const result = await fetchOpenOmieTitles(
    { appKey: "key", appSecret: "secret" },
    "org-1",
    "receivable",
    new Map(),
    fetchImpl as never,
    { counterpartyNames: new Map(), counterpartyDocs: new Map(), categoryNames: new Map(), accountNames: new Map() },
    { changedFrom: "18/12/2026", changedTo: "21/12/2026" }
  );

  const titleCall = calls.find((call) => call.call === "ListarContasReceber");
  assert.equal(titleCall?.param.filtrar_por_data_de, "18/12/2026");
  assert.equal(titleCall?.param.filtrar_por_data_ate, "21/12/2026");
  assert.equal(titleCall?.param.filtrar_apenas_titulos_em_aberto, undefined);
  assert.equal(result.mode, "incremental");
  assert.equal(result.complete, false);
  assert.equal(result.rows.length, 2);
  assert.deepEqual(result.rows.map((row) => row.status), ["baixado", "cancelado"]);
  assert.equal(result.rows[0].paid_amount_minor, 10000);
  assert.equal(result.rows[0].balance_minor, 0);
  assert.equal(result.rows[1].balance_minor, 0);
});

import { fetchSettledOmieTitles } from "../lib/omie/title-sync";

test("histórico liquidado enriquece contraparte e não força cancelado como baixa", async () => {
  const calls: string[] = [];
  const fetchImpl = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { call: string; param: Array<Record<string, unknown>> };
    calls.push(body.call);
    if (body.call === "ListarContasReceber") {
      return jsonResponse({
        total_de_registros: 2,
        total_de_paginas: 1,
        conta_receber_cadastro: [
          {
            codigo_lancamento_omie: 8001,
            codigo_cliente_fornecedor: 321,
            numero_documento: "00055009",
            data_vencimento: "12/11/2026",
            valor_documento: 7992.5,
            status_titulo: "RECEBIDO",
          },
          {
            codigo_lancamento_omie: 8002,
            codigo_cliente_fornecedor: 321,
            numero_documento: "00055010",
            data_vencimento: "12/11/2026",
            valor_documento: 100,
            status_titulo: "CANCELADO",
          },
        ],
      });
    }
    if (body.call === "ListarClientes") {
      return jsonResponse({
        clientes_cadastro: [{
          codigo_cliente_omie: 321,
          razao_social: "MEG ACAI INDUSTRIA E DISTRIBUICAO LTDA",
          cnpj_cpf: "15.363.442/0001-70",
        }],
      });
    }
    if (body.call === "ListarMovimentos") {
      return jsonResponse({ nTotPaginas: 1, movimentos: [
        { detalhes: { nCodTitulo: 8001, cNatureza: "R", nJuros: 10, nMulta: 0, nDesconto: 0, nValorMovCC: 8002.5 } },
      ] });
    }
    throw new Error(`chamada inesperada ${body.call}`);
  };
  const enrichment = { counterpartyNames: new Map(), counterpartyDocs: new Map(), categoryNames: new Map(), accountNames: new Map() };
  const result = await fetchSettledOmieTitles(
    CREDENTIALS, "org-1", "receivable", { de: "01/11/2026", ate: "30/11/2026" },
    enrichment.counterpartyNames, fetchImpl, enrichment
  );
  assert.deepEqual(calls, ["ListarContasReceber", "ListarClientes", "ListarMovimentos"]);
  assert.equal(result.rows[0].counterparty_name, "MEG ACAI INDUSTRIA E DISTRIBUICAO LTDA");
  assert.equal(result.rows[0].counterparty_doc, "15.363.442/0001-70");
  assert.equal(result.rows[0].status, "baixado");
  assert.equal(result.rows[1].status, "cancelado");
  assert.equal(result.rows[0].settlement_interest_minor, 1000);
  assert.equal(result.rows[0].paid_amount_minor, 800250);
  assert.equal(result.settlementCoverage.withInterest, 1);
});

test("histórico: sem nValorMovCC, pago é a composição e data vem do movimento", async () => {
  // Forma provada no QA 2026-12-29: quebra gravou, mas pago ficou =
  // principal e settlement_date nula — nValorMovCC não veio e a listagem
  // não entrega data de baixa. resumo.nValPago repetia o principal.
  const fetchImpl = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { call: string };
    if (body.call === "ListarContasReceber") {
      return jsonResponse({
        total_de_registros: 3, total_de_paginas: 1,
        conta_receber_cadastro: [
          { codigo_lancamento_omie: 9101, codigo_cliente_fornecedor: 321, numero_documento: "1", data_vencimento: "10/11/2026", valor_documento: 1000, valor_pago: 1000, status_titulo: "RECEBIDO" },
          { codigo_lancamento_omie: 9102, codigo_cliente_fornecedor: 321, numero_documento: "2", data_vencimento: "10/11/2026", valor_documento: 500, valor_pago: 500, status_titulo: "RECEBIDO" },
          { codigo_lancamento_omie: 9103, codigo_cliente_fornecedor: 321, numero_documento: "3", data_vencimento: "10/11/2026", valor_documento: 700, valor_pago: 700, status_titulo: "RECEBIDO" },
        ],
      });
    }
    if (body.call === "ListarClientes") {
      return jsonResponse({ clientes_cadastro: [{ codigo_cliente_omie: 321, razao_social: "CLIENTE LTDA" }] });
    }
    if (body.call === "ListarMovimentos") {
      return jsonResponse({ nTotPaginas: 1, movimentos: [
        // Com juros: total do movimento é só o principal -> composição vence.
        // Data só na parte aninhada (cabecalho), com vencimento junto para
        // provar que vencimento nunca vira data de baixa — forma do QA
        // 2026-12-29, onde dDtPagto no topo não existia e a data ficou nula.
        { cabecalho: { dDtLancamento: "20/11/2026", dDtVencimento: "10/11/2026" }, detalhes: { nCodTitulo: 9101, cNatureza: "R", nJuros: 25, nMulta: 5, nDesconto: 0 }, resumo: { nValPago: 1000, nValAberto: 0 } },
        // Divergência real: total 520 ≠ composição 510 ≠ principal 500.
        { detalhes: { nCodTitulo: 9102, cNatureza: "R", nJuros: 10, nMulta: 0, nDesconto: 0, nValorMovCC: 520, dDataMovimento: "21/11/2026" }, resumo: { nValPago: 520, nValAberto: 0 } },
        // 9103 sem movimento: mantém comportamento anterior.
      ] });
    }
    throw new Error(`chamada inesperada ${body.call}`);
  };
  const enrichment = { counterpartyNames: new Map(), counterpartyDocs: new Map(), categoryNames: new Map(), accountNames: new Map() };
  const result = await fetchSettledOmieTitles(
    CREDENTIALS, "org-1", "receivable", { de: "01/11/2026", ate: "30/11/2026" },
    enrichment.counterpartyNames, fetchImpl, enrichment
  );
  const [comJuros, divergente, semQuebra] = result.rows;
  assert.equal(comJuros.paid_amount_minor, 103000);
  assert.equal(comJuros.settlement_date, "2026-11-20");
  assert.equal(divergente.paid_amount_minor, 52000);
  assert.equal(divergente.settlement_date, "2026-11-21");
  assert.equal(semQuebra.paid_amount_minor, 70000);
  assert.equal(semQuebra.settlement_date, null);
  assert.equal(result.settlementCoverage.paidFromComposition, 1);
  assert.equal(result.settlementCoverage.paidFromMovement, 1);
  assert.equal(result.settlementCoverage.compositionDivergent, 1);
  assert.equal(result.settlementCoverage.withSettlementDate, 2);
  assert.ok(result.settlementCoverage.movementDateFields.includes("dDtLancamento"));
  assert.ok(result.settlementCoverage.movementDateFields.includes("dDataMovimento"));
});
