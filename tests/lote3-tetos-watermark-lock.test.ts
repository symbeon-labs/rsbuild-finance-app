import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readAllRows } from "../lib/api/read-all";
import {
  fetchOmieEnrichment,
  fetchOmieMovements,
  fetchOmiePriceTables,
  fetchOmieProducts,
  fetchOpenOmieTitles,
  fetchSettledOmieTitles,
} from "../lib/omie/title-sync";

const read = (path: string) => readFileSync(path, "utf8");
// Pausas de 300ms entre páginas são o ritmo real respeitado na Omie;
// os testes de paginação longa pagam esse ritmo de propósito.
const CREDENTIALS = { appKey: "app-key-teste", appSecret: "app-secret-teste" };

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function title(id: number) {
  return {
    codigo_lancamento_omie: id,
    codigo_cliente_fornecedor: 45,
    numero_documento: `DOC-${id}`,
    data_vencimento: "10/01/2027",
    valor_documento: 100,
    status_titulo: "A VENCER",
    codigo_categoria: "1.01",
    id_conta_corrente: 777,
  };
}

// --- Paginação API Omie completa ---

test("títulos: pagina além do teto antigo de 60 até total_de_paginas", async () => {
  const pages: number[] = [];
  const fetchImpl = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { call: string; param: Array<Record<string, unknown>> };
    if (body.call === "ListarContasReceber") {
      const page = Number(body.param[0].pagina);
      pages.push(page);
      return jsonResponse({
        total_de_registros: 6500,
        total_de_paginas: 65,
        conta_receber_cadastro: [title(1000 + page)],
      });
    }
    if (body.call === "ListarClientes") {
      return jsonResponse({ clientes_cadastro: [{ codigo_cliente_omie: 45, nome_fantasia: "Cliente", cnpj_cpf: "1" }] });
    }
    throw new Error(`chamada inesperada ${body.call}`);
  };
  const result = await fetchOpenOmieTitles(CREDENTIALS, "org-1", "receivable", new Map(), fetchImpl as never, {
    counterpartyDocs: new Map(), categoryNames: new Map(), accountNames: new Map(),
    counterpartyLookupAttempted: new Set(), titleBalances: new Map(),
  });
  assert.equal(pages.length, 65);
  assert.equal(result.pagesFetched, 65);
  assert.equal(result.paginationComplete, true);
  assert.equal(result.complete, true);
  assert.equal(result.rows.length, 65);
});

test("títulos: página vazia antes do fim é falha nomeada, não sucesso parcial", async () => {
  const fetchImpl = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { param: Array<Record<string, unknown>> };
    const page = Number(body.param[0].pagina);
    return jsonResponse({
      total_de_registros: 300,
      total_de_paginas: 3,
      conta_receber_cadastro: page === 2 ? [] : [title(page)],
    });
  };
  await assert.rejects(
    fetchOpenOmieTitles(CREDENTIALS, "org-1", "receivable", new Map(), fetchImpl as never),
    (error: unknown) => {
      assert.match(String((error as Error).message), /incompleta/);
      assert.equal((error as { code?: string }).code, "omie_pagination_incomplete");
      return true;
    }
  );
});

test("títulos: total acima do teto de segurança falha nomeado sem varrer tudo", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return jsonResponse({ total_de_registros: 200000, total_de_paginas: 2000, conta_receber_cadastro: [title(1)] });
  };
  await assert.rejects(
    fetchOpenOmieTitles(CREDENTIALS, "org-1", "receivable", new Map(), fetchImpl as never),
    /teto de segurança/
  );
  assert.equal(calls, 1);
});

test("enriquecimento: erro não é engolido e pagina além de 20", async () => {
  const failing = async () => jsonResponse({ faultstring: "erro categorias" });
  // executeOmieCall transforma faultstring em OmieClientError; antes o
  // enriquecimento engolia e o sync gravava sucesso com código cru.
  await assert.rejects(fetchOmieEnrichment(CREDENTIALS, failing as never));

  const pages: number[] = [];
  const fetchImpl = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { call: string; param: Array<Record<string, unknown>> };
    const page = Number(body.param[0].pagina);
    if (body.call === "ListarCategorias") {
      pages.push(page);
      return jsonResponse({
        total_de_registros: 2500, total_de_paginas: 25,
        categoria_cadastro: [{ codigo: `1.${page}`, descricao: `Categoria ${page}` }],
      });
    }
    return jsonResponse({ total_de_registros: 1, total_de_paginas: 1, ListarContasCorrentes: [{ nCodCC: 777, descricao: "Banco", codigo_banco: "341" }] });
  };
  const enrichment = await fetchOmieEnrichment(CREDENTIALS, fetchImpl as never);
  assert.equal(pages.length, 25);
  assert.equal(enrichment.categoryNames.size, 25);
  assert.equal(enrichment.accountNames.get(777), "Banco · 341");
});

test("movimentos/produtos/tabelas: paginam até o total, sem teto 50/10", async () => {
  const movementsFetch = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { param: Array<Record<string, unknown>> };
    const page = Number(body.param[0].nPagina);
    return jsonResponse({
      nTotPaginas: 55,
      movimentos: [{ nValor: 10, dDtPagto: "01/12/2026", cDescricao: `Mov ${page}` }],
    });
  };
  const movements = await fetchOmieMovements(CREDENTIALS, "01/12/2026", "31/12/2026", {
    fetchImpl: movementsFetch as never, sleep: async () => undefined,
  });
  assert.equal(movements.length, 55);

  const productsFetch = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { param: Array<Record<string, unknown>> };
    const page = Number(body.param[0].pagina);
    return jsonResponse({
      total_de_paginas: 52, total_de_registros: 5200,
      produto_servico_cadastro: [{ codigo: `P${page}`, descricao: `Produto ${page}`, valor_unitario: 1 }],
    });
  };
  const products = await fetchOmieProducts(CREDENTIALS, {
    fetchImpl: productsFetch as never, sleep: async () => undefined,
  });
  assert.equal(products.length, 52);

  const tablesFetch = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { param: Array<Record<string, unknown>> };
    const page = Number(body.param[0].nPagina);
    return jsonResponse({
      nTotPaginas: 12,
      listaTabelasPreco: [{ nCodTabPreco: page, cNome: `Tabela ${page}`, cAtiva: "S" }],
    });
  };
  const tables = await fetchOmiePriceTables(CREDENTIALS, {
    fetchImpl: tablesFetch as never, sleep: async () => undefined,
  });
  assert.equal(tables.length, 12);
});

test("histórico: quebra de baixa pagina movimentos até o total", async () => {
  let movementPages = 0;
  const fetchImpl = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { call: string; param: Array<Record<string, unknown>> };
    if (body.call === "ListarContasReceber") {
      return jsonResponse({
        total_de_registros: 1, total_de_paginas: 1,
        conta_receber_cadastro: [{ ...title(9001), status_titulo: "RECEBIDO" }],
      });
    }
    if (body.call === "ListarClientes") {
      return jsonResponse({ clientes_cadastro: [{ codigo_cliente_omie: 45, nome_fantasia: "Cliente", cnpj_cpf: "1" }] });
    }
    if (body.call === "ListarMovimentos") {
      movementPages += 1;
      return jsonResponse({
        nTotPaginas: 51,
        movimentos: [{
          detalhes: { nCodTitulo: 9001, cNatureza: "R", nJuros: 0, nMulta: 0, nDesconto: 0, nValorMovCC: 100 },
          resumo: { nValPago: 100 },
        }],
      });
    }
    throw new Error(`chamada inesperada ${body.call}`);
  };
  const result = await fetchSettledOmieTitles(
    CREDENTIALS, "org-1", "receivable", { de: "01/12/2026", ate: "31/12/2026" },
    new Map(), fetchImpl as never,
    { counterpartyDocs: new Map(), categoryNames: new Map(), accountNames: new Map(), counterpartyLookupAttempted: new Set(), titleBalances: new Map() }
  );
  assert.equal(movementPages, 51);
  assert.equal(result.settlementCoverage.movementsComplete, true);
  assert.equal(result.rejectedByMapper, 0);
});

// --- Watermark / sucesso só completo (fiação da rota) ---

test("sync: incompleto não grava sucesso nem avança watermark", () => {
  const route = read("app/api/omie/sync-titles/route.ts");
  assert.match(route, /omiePaginationIncomplete/);
  assert.match(route, /paginationComplete/);
  assert.match(route, /rejectedByMapper/);
  // Evento de sucesso (que carrega watermarkAt) só depois da trava de completude.
  assert.ok(route.indexOf("if (!paginationComplete || rejectedByMapper > 0)") <
    route.indexOf('eventType: "integration.omie_titles_synced"'));
  assert.ok(route.indexOf("watermarkAt: syncStartedAt.toISOString()") >
    route.indexOf("if (!paginationComplete || rejectedByMapper > 0)"));
  // Leitura do watermark ignora evento parcial/incompleto.
  assert.match(route, /meta\.paginationComplete !== false/);
});

// --- Leituras locais: helper único >1000 ---

test("readAllRows: atravessa o corte de 1000 do PostgREST", async () => {
  const total = 2469;
  const all = Array.from({ length: total }, (_, i) => ({ id: i + 1 }));
  const result = await readAllRows(async (from, to) => ({
    data: all.slice(from, Math.min(to + 1, from + 1000)),
    error: null,
  }));
  assert.equal(result.rows.length, total);
  assert.equal(result.truncated, false);
});

test("readAllRows: flag truncado honesta no teto (exato não trunca, acima trunca)", async () => {
  const pageOf = (total: number) => async (from: number, to: number) => ({
    data: Array.from({ length: total }, (_, i) => i).slice(from, to + 1),
    error: null,
  });
  const exact = await readAllRows(pageOf(20000), { maxRows: 20000 });
  assert.equal(exact.rows.length, 20000);
  assert.equal(exact.truncated, false);
  const over = await readAllRows(pageOf(20001), { maxRows: 20000 });
  assert.equal(over.rows.length, 20000);
  assert.equal(over.truncated, true);
  await assert.rejects(
    readAllRows(async () => ({ data: null, error: new Error("boom") })),
    /boom/
  );
});

test("leituras locais da conciliação usam o helper único, sem .limit cortado", () => {
  for (const file of [
    "app/api/titles/route.ts",
    "app/api/imports/route.ts",
    "app/api/erp-movements/route.ts",
    "app/api/reconciliation-evidence/route.ts",
    "app/api/omie/read-only/route.ts",
    "app/api/omie/titles/route.ts",
    "app/api/omie/products/route.ts",
    "app/api/data-intake/route.ts",
    "app/api/reconciliation/bank-suggestions/route.ts",
    "app/api/access-directory/route.ts",
    "app/api/observability/summary/route.ts",
  ]) {
    const source = read(file);
    assert.match(source, /readAllRows/, file);
    const codeOnly = source.split("\n").filter((line) => !line.trim().startsWith("//")).join("\n");
    assert.doesNotMatch(codeOnly, /\.limit\((5000|10000|20000|50000)\)/, file);
  }

  assert.match(read("app/api/titles/route.ts"), /truncated: receivableTruncated \|\| payableTruncated/);
});

// --- Lock no banco cobrindo todos os modos/rotas ---

test("lock: claim antes do Omie em todos os modos e rotas laterais", () => {
  const route = read("app/api/omie/sync-titles/route.ts");
  assert.match(route, /claimOmieSyncLock/);
  assert.doesNotMatch(route, /syncInFlight/);
  for (const mode of ["history", "movements", "products", "products-costs", "products-price-tables", "products-prices"]) {
    assert.ok(route.includes(`"${mode}"`), mode);
  }
  assert.ok(route.indexOf("claimOmieSyncLock(admin") < route.indexOf("fetchOmieEnrichment(credentials)"),
    "claim antes da primeira chamada Omie de qualquer modo");
  assert.match(read("lib/api/omie-call-audit.ts"), /claimOmieSyncLock/);
  assert.match(read("app/api/agents/omie-mcp/route.ts"), /claimOmieSyncLock/);
  assert.match(read("lib/api/omie-sync-lock.ts"), /omie_sync_in_progress/);
  assert.match(read("lib/api/omie-sync-lock.ts"), /omie_sync_lock_unavailable/);
});

test("migration do lock: índice único parcial + RPCs só service_role", () => {
  const sql = read("supabase/migrations/20270113000000_lote3_tetos_watermark_lock.sql");
  assert.match(sql, /create unique index if not exists integration_runs_omie_one_running_per_org/);
  assert.match(sql, /where target_system = 'omie' and status = 'running'/);
  assert.match(sql, /claim_omie_sync_run/);
  assert.match(sql, /finish_omie_sync_run/);
  assert.match(sql, /omie_sync_in_progress/);
  assert.match(sql, /lock_expired/);
  assert.match(sql, /revoke all on function public\.claim_omie_sync_run\(uuid, text, uuid, text, jsonb\)\s+from public, anon, authenticated/);
  assert.match(sql, /grant execute on function public\.claim_omie_sync_run\(uuid, text, uuid, text, jsonb\)\s+to service_role/);
});
