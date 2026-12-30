import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  candidateNumericCode,
  fetchOmieProductCostSingle,
  fetchOmieProductPriceSingle,
  fetchOmieProductSingle,
  sanitizeOmieErrorDetail,
  marginSignal,
  parseConsultarProduto,
  parseSingleProductCost,
  parseSingleProductPrice,
} from "../lib/omie/product-single-sync";
import {
  assertOmieReadOnlyCall,
  type OmieEnvCredentials,
} from "../lib/omie/read-only-policy";

const CREDENTIALS: OmieEnvCredentials = { appKey: "1234567890", appSecret: "super-secret-value" };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("ConsultarProduto entra na allowlist de leitura; escrita segue recusada", () => {
  assert.doesNotThrow(() => assertOmieReadOnlyCall("geral/produtos", "ConsultarProduto"));
  for (const call of ["AlterarProduto", "IncluirProduto", "ExcluirProduto", "UpsertProduto"]) {
    assert.throws(
      () => assertOmieReadOnlyCall("geral/produtos", call),
      (error: unknown) => (error as { code?: string }).code === "omie_call_not_allowed"
    );
  }
  // Mesmo método em caminho errado não entra: allowlist é fechada por par.
  assert.throws(() => assertOmieReadOnlyCall("financas/contapagar", "ConsultarProduto"));
});

test("parser do produto casa o código e mapeia os mesmos campos da lista", () => {
  const parsed = parseConsultarProduto(
    {
      codigo: "ABC-1",
      codigo_produto: 98765,
      descricao: "Açaí 10kg",
      valor_unitario: 123.45,
      unidade: "CX",
      ncm: "0811.90.00",
      ean: "7890000000001",
      codigo_familia: 12,
      descricao_familia: "Congelados",
      tabelas_preco: [
        { nCodTabPreco: 3, cNomeTabPreco: "Atacado", nValorTabPreco: 99.9 },
        { nCodTabPreco: 0, cNomeTabPreco: "Inválida", nValorTabPreco: 10 },
        { nCodTabPreco: 4, cNomeTabPreco: "Zero", nValorTabPreco: 0 },
      ],
    },
    "ABC-1"
  );
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.numericCode, 98765);
  assert.deepEqual(parsed.fields, {
    description: "Açaí 10kg",
    unit_price_minor: 12345,
    unit: "CX",
    ncm: "0811.90.00",
    ean: "7890000000001",
    family_code: "12",
    family_name: "Congelados",
  });
  assert.deepEqual(parsed.tablePrices, [{ table_code: "3", table_name: "Atacado", price_minor: 9990 }]);
});

test("parser do produto aceita cadastro aninhado e código só em codigo_produto", () => {
  const parsed = parseConsultarProduto(
    { produto_servico_cadastro: { codigo_produto: 555, descricao: "Item", valor_unitario: 10 } },
    "555"
  );
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.numericCode, 555);
  assert.equal(parsed.fields.unit_price_minor, 1000);
  // Campo ausente fica undefined: a rota preserva o dado local.
  assert.equal(parsed.fields.unit, undefined);
  assert.equal(parsed.fields.family_name, undefined);
});

test("código retornado diferente ou ausente não confirma o produto", () => {
  const mismatch = parseConsultarProduto({ codigo: "OUTRO", codigo_produto: 111 }, "ABC-1");
  assert.deepEqual(mismatch, { ok: false, reason: "code_mismatch", returnedCode: "OUTRO" });
  const absent = parseConsultarProduto({ descricao: "Sem código" }, "ABC-1");
  assert.deepEqual(absent, { ok: false, reason: "code_absent", returnedCode: null });
  const empty = parseConsultarProduto(null, "ABC-1");
  assert.equal(empty.ok, false);
});

test("família código 0 vira null, nunca agrupamento inventado", () => {
  const parsed = parseConsultarProduto(
    { codigo: "X1", codigo_familia: 0, descricao_familia: "" },
    "X1"
  );
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.fields.family_code, null);
  assert.equal(parsed.fields.family_name, null);
});

test("custo só confirma com cCodigo do item; zero vira null", () => {
  const synced = parseSingleProductCost(
    { produtos: [{ cCodigo: "ABC-1", nCMC: 0, nPrecoUltComp: 0, nSaldo: 7 }] },
    "ABC-1"
  );
  assert.deepEqual(synced, {
    status: "synced",
    cost_cmc_minor: null,
    last_purchase_minor: null,
    stock_balance: 7,
  });
  const withCost = parseSingleProductCost(
    { produtos: [{ cCodigo: "ABC-1", nCMC: 80.5, nPrecoUltComp: 79, nSaldo: 2 }] },
    "ABC-1"
  );
  assert.equal(withCost.status, "synced");
  if (withCost.status === "synced") {
    assert.equal(withCost.cost_cmc_minor, 8050);
    assert.equal(withCost.last_purchase_minor, 7900);
  }
});

test("filtro de custo ignorado (outro produto) não grava custo alheio", () => {
  const ignored = parseSingleProductCost(
    { produtos: [{ cCodigo: "PRIMEIRO-DO-CATALOGO", nCMC: 10, nPrecoUltComp: 9 }] },
    "ABC-1"
  );
  assert.deepEqual(ignored, {
    status: "not_confirmed",
    reason: "filter_ignored",
    returnedCode: "PRIMEIRO-DO-CATALOGO",
  });
  const empty = parseSingleProductCost({ produtos: [] }, "ABC-1");
  assert.equal(empty.status, "not_confirmed");
});

test("preço de tabela só confirma com cCodigoProduto do item e valor > 0", () => {
  const table = { table_code: "3", table_name: "Atacado", table_active: true };
  const synced = parseSingleProductPrice(
    { listaTabelaPreco: { itensTabela: [{ cCodigoProduto: "ABC-1", nValorTabela: 99.9, nValorOriginal: 110, cManual: "S" }] } },
    table,
    "ABC-1"
  );
  assert.equal(synced.status, "synced");
  if (synced.status === "synced") {
    assert.equal(synced.price_minor, 9990);
    assert.equal(synced.original_minor, 11000);
    assert.equal(synced.manual, true);
  }
  const ignored = parseSingleProductPrice(
    { listaTabelaPreco: { itensTabela: [{ cCodigoProduto: "OUTRO", nValorTabela: 10 }] } },
    table,
    "ABC-1"
  );
  assert.equal(ignored.status, "not_confirmed");
  if (ignored.status === "not_confirmed") assert.equal(ignored.reason, "filter_ignored");
  const zero = parseSingleProductPrice(
    { listaTabelaPreco: { itensTabela: [{ cCodigoProduto: "ABC-1", nValorTabela: 0 }] } },
    table,
    "ABC-1"
  );
  assert.equal(zero.status, "not_confirmed");
  if (zero.status === "not_confirmed") assert.equal(zero.reason, "price_absent");
});

test("código numérico candidato: resposta primeiro, omieCode numérico depois", () => {
  assert.equal(candidateNumericCode("ABC-1", 98765), 98765);
  assert.equal(candidateNumericCode("98765", null), 98765);
  assert.equal(candidateNumericCode("ABC-1", null), null);
});

test("margem/sinal recalculados com a régua da tela", () => {
  assert.deepEqual(marginSignal(10000, null), { marginPercent: null, signal: "sem custo" });
  assert.deepEqual(marginSignal(10000, 12000), { marginPercent: -20, signal: "abaixo do custo" });
  assert.deepEqual(marginSignal(10000, 9000), { marginPercent: 10, signal: "margem baixa" });
  assert.deepEqual(marginSignal(10000, 5000), { marginPercent: 50, signal: "ok" });
});

test("fetchers chamam só o item: codigo e lista_produtos documentado", async () => {
  const calls: Array<{ url: string; call: string; param: Array<Record<string, unknown>> }> = [];
  const fetchImpl = async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { call: string; param: Array<Record<string, unknown>> };
    calls.push({ url, call: body.call, param: body.param });
    if (body.call === "ConsultarProduto") {
      return jsonResponse({ codigo: "ABC-1", codigo_produto: 98765, descricao: "Item", valor_unitario: 10, tabelas_preco: [{ nCodTabPreco: 3, cNomeTabPreco: "Atacado", nValorTabPreco: 12 }] });
    }
    return jsonResponse({ produtos: [{ cCodigo: "ABC-1", nCMC: 5, nPrecoUltComp: 4, nSaldo: 1 }] });
  };

  const product = await fetchOmieProductSingle(CREDENTIALS, "ABC-1", { fetchImpl });
  assert.equal(product.ok, true);
  if (product.ok) assert.deepEqual(product.tablePrices, [{ table_code: "3", table_name: "Atacado", price_minor: 1200 }]);
  const cost = await fetchOmieProductCostSingle(
    CREDENTIALS,
    { omieCode: "ABC-1", positionDate: "29/12/2026" },
    { fetchImpl }
  );
  assert.equal(cost.status, "synced");

  // 2 chamadas no total: tabela selecionada vem do ConsultarProduto,
  // ListarTabelaItens (sem filtro de produto) não é chamado por item.
  assert.deepEqual(calls.map((c) => c.call), ["ConsultarProduto", "ListarPosEstoque"]);
  assert.deepEqual(calls[0].param, [{ codigo: "ABC-1" }]);
  assert.deepEqual(calls[1].param[0].lista_produtos, [{ cCodigo: "ABC-1" }]); // só uma tag: nCodProd+cCodigo = Client-103 no QA
  assert.equal(calls[1].param[0].nCodProd, undefined);
  assert.equal(calls[1].param[0].nRegPorPagina, 1);
  assert.equal(calls[1].param[0].nPagina, 1);
});

test("erro Omie sanitizado: detalhe útil sem credencial", () => {
  const detail = sanitizeOmieErrorDetail(new Error("SOAP fault: tag nCodProd inválida app_secret=super-secret-value token: abc123"));
  assert.match(detail, /nCodProd inválida/);
  assert.doesNotMatch(detail, /super-secret-value|abc123/);
});

test("rota e tela do item mantêm o contrato (guard, fila, auditoria, ação por linha)", () => {
  const root = process.cwd();
  const route = fs.readFileSync(path.join(root, "app/api/omie/products/sync-item/route.ts"), "utf8");
  assert.match(route, /requireOrgContext\(request, organizationId, \["owner", "admin", "operator"\]/);
  assert.match(route, /requireOmieGate/);
  assert.match(route, /resolveStoredOrgOmieCredentials/);
  assert.match(route, /integration\.omie_product_item_sync_started/);
  assert.match(route, /integration\.omie_product_item_synced/);
  assert.match(route, /omieSyncBackoffUntil/);
  assert.match(route, /status", "running"/);
  assert.match(route, /omieCalls/);
  assert.match(route, /selectedTableCode/);
  assert.match(route, /ITEM_COOLDOWN_MS/);
  assert.match(route, /sanitizeOmieErrorDetail/);
  assert.match(route, /fetchOmieProductPriceSingle/);
  // Nunca cria snapshot novo nem escreve no Omie.
  assert.doesNotMatch(route, /from\("erp_snapshots"\)\s*\.insert/);
  assert.doesNotMatch(route, /AlterarProduto|IncluirProduto/);

  const view = fs.readFileSync(path.join(root, "app/components/finance/precificacao-view.tsx"), "utf8");
  assert.match(view, /\/api\/omie\/products\/sync-item/);
  assert.match(view, /Sincronizar item \$\{p\.description\}/);
  assert.match(view, /minHeight: 44, minWidth: 44/);
  assert.match(view, /tableCode: priceTable \|\| undefined/);
});

test("tabelas_preco na raiz da resposta também confirma a tabela", () => {
  const parsed = parseConsultarProduto(
    { produto_servico_cadastro: { codigo: "ABC-1", valor_unitario: 10 }, tabelas_preco: [{ nCodTabPreco: 3, cNomeTabPreco: "Atacado", nValorTabPreco: 12 }] },
    "ABC-1"
  );
  assert.equal(parsed.ok, true);
  if (parsed.ok) assert.deepEqual(parsed.tablePrices, [{ table_code: "3", table_name: "Atacado", price_minor: 1200 }]);
});

test("fallback de tabela procura o item só na tabela selecionada", async () => {
  const calls: Array<Record<string, unknown>> = [];
  const fetchImpl = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { param: Array<Record<string, unknown>> };
    calls.push(body.param[0]);
    const page = Number(body.param[0].nPagina);
    const items = page === 1
      ? [{ cCodigoProduto: "OUTRO", nValorTabela: 1 }]
      : [{ cCodigoProduto: "ABC-1", nValorTabela: 12.5 }];
    return jsonResponse({ listaTabelaPreco: { nTotPaginas: 2, itensTabela: items } });
  };
  const result = await fetchOmieProductPriceSingle(
    CREDENTIALS,
    { table_code: "3", table_name: "Atacado", table_active: true },
    "ABC-1",
    { fetchImpl }
  );
  assert.equal(result.status, "synced");
  if (result.status === "synced") assert.equal(result.price_minor, 1250);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].cCodigoProduto, "ABC-1");
  assert.equal(calls[1].cCodigoProduto, undefined);
  assert.ok(calls.every((c) => c.nCodTabPreco === 3));
});
