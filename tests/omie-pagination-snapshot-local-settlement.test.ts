import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  fetchOpenOmieTitles,
  mapOmieTitle,
  preserveLocalTitleState,
} from "../lib/omie/title-sync";
import {
  ERP_MOVEMENTS_SNAPSHOT_OR_FILTER,
  isErpMovementsSnapshotLabel,
  omieMovementsSourceLabel,
} from "../lib/erp-movements-snapshot";
import { PRODUCTS_SNAPSHOT_LABEL } from "../lib/omie-products-registry";

const read = (path: string) => readFileSync(path, "utf8");
const CREDENTIALS = { appKey: "app-key-teste", appSecret: "app-secret-teste" };

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function title(id: number, extra: Record<string, unknown> = {}) {
  return {
    codigo_lancamento_omie: id,
    codigo_cliente_fornecedor: 45,
    numero_documento: `DOC-${id}`,
    data_vencimento: "10/01/2027",
    valor_documento: 100,
    status_titulo: "A VENCER",
    codigo_categoria: "1.01",
    id_conta_corrente: 777,
    ...extra,
  };
}

const enrichment = () => ({
  counterpartyDocs: new Map(),
  categoryNames: new Map(),
  accountNames: new Map(),
  counterpartyLookupAttempted: new Set([45]),
  titleBalances: new Map(),
});

async function expectPaginationIncomplete(payload: Record<string, unknown>) {
  const fetchImpl = async () => jsonResponse(payload);
  await assert.rejects(
    fetchOpenOmieTitles(CREDENTIALS, "org-1", "receivable", new Map(), fetchImpl as never, enrichment()),
    (error: unknown) => {
      assert.equal((error as { code?: string }).code, "omie_pagination_incomplete");
      return true;
    }
  );
}

// --- D01: complete exige total_de_paginas válido e records >= reportedTotal ---

test("D01: sem total_de_paginas não presume 1 página nem fecha completo", async () => {
  await expectPaginationIncomplete({
    total_de_registros: 1,
    conta_receber_cadastro: [title(1)],
  });
});

test("D01: total_de_paginas inválido (0 com registros, fracionário, texto) falha nomeado", async () => {
  await expectPaginationIncomplete({
    total_de_registros: 1, total_de_paginas: 0,
    conta_receber_cadastro: [title(1)],
  });
  await expectPaginationIncomplete({
    total_de_registros: 1, total_de_paginas: 1.5,
    conta_receber_cadastro: [title(1)],
  });
  await expectPaginationIncomplete({
    total_de_registros: 1, total_de_paginas: "muitas",
    conta_receber_cadastro: [title(1)],
  });
  await expectPaginationIncomplete({
    total_de_paginas: 1,
    conta_receber_cadastro: [title(1)],
  });
});

test("D01: registros lidos abaixo do total reportado é incompleto, não sucesso", async () => {
  // Página única "completa" mas curta: 2 de 3 reportados.
  await expectPaginationIncomplete({
    total_de_registros: 3, total_de_paginas: 1,
    conta_receber_cadastro: [title(1), title(2)],
  });
  // Todas as páginas percorridas, mas curtas: 2 de 300 reportados.
  const fetchImpl = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { param: Array<Record<string, unknown>> };
    const page = Number(body.param[0].pagina);
    return jsonResponse({
      total_de_registros: 300, total_de_paginas: 3,
      conta_receber_cadastro: [title(page)],
    });
  };
  await assert.rejects(
    fetchOpenOmieTitles(CREDENTIALS, "org-1", "receivable", new Map(), fetchImpl as never, enrichment()),
    (error: unknown) => {
      assert.equal((error as { code?: string }).code, "omie_pagination_incomplete");
      assert.match(String((error as Error).message), /3 registro\(s\) lido\(s\) de 300/);
      return true;
    }
  );
});

test("D01: totais válidos e registros >= reportado completa (incl. vazio 0/0)", async () => {
  const fetchImpl = async () => jsonResponse({
    total_de_registros: 2, total_de_paginas: 1,
    conta_receber_cadastro: [title(1), title(2)],
  });
  const result = await fetchOpenOmieTitles(
    CREDENTIALS, "org-1", "receivable", new Map(), fetchImpl as never, enrichment());
  assert.equal(result.paginationComplete, true);
  assert.equal(result.complete, true);
  assert.equal(result.reportedTotal, 2);

  const empty = await fetchOpenOmieTitles(
    CREDENTIALS, "org-1", "receivable", new Map(),
    (async () => jsonResponse({
      total_de_registros: 0, total_de_paginas: 0, conta_receber_cadastro: [],
    })) as never,
    enrichment());
  assert.equal(empty.complete, true);
  assert.equal(empty.rows.length, 0);
});

// --- D02: snapshot de movimentos filtra source_label ---

test("D02: só labels de movimentos/manual são snapshot de movimentos", () => {
  assert.equal(isErpMovementsSnapshotLabel(omieMovementsSourceLabel("01/11/2026", "30/11/2026")), true);
  assert.equal(isErpMovementsSnapshotLabel("manual_import"), true);
  assert.equal(isErpMovementsSnapshotLabel(PRODUCTS_SNAPSHOT_LABEL), false);
  assert.equal(isErpMovementsSnapshotLabel(null), false);
  assert.equal(isErpMovementsSnapshotLabel("Omie"), false);
  assert.match(ERP_MOVEMENTS_SNAPSHOT_OR_FILTER, /source_label\.eq\.manual_import/);
  assert.match(ERP_MOVEMENTS_SNAPSHOT_OR_FILTER, /source_label\.like\."Omie movimentos %"/);
});

test("D02: GET erp-movements filtra snapshot e sync-titles cria o mesmo label", () => {
  const route = read("app/api/erp-movements/route.ts");
  assert.match(route, /\.or\(ERP_MOVEMENTS_SNAPSHOT_OR_FILTER\)/);
  const sync = read("app/api/omie/sync-titles/route.ts");
  assert.match(sync, /source_label: omieMovementsSourceLabel\(from, to\)/);
  assert.match(sync, /source_label: "Omie produtos"/);
});

// --- A3: baixa local com desconto/juros não reabre nem perde componentes ---

function openRow(side: "payable" | "receivable", amount = 1000) {
  const row = mapOmieTitle("org-1", side, title(7, { valor_documento: amount }), new Map());
  assert.ok(row);
  assert.equal(row.settlement_discount_minor, null);
  return row;
}

test("A3: quitado com desconto não reabre como parcial e preserva componentes", () => {
  const row = openRow("receivable");
  const [preserved] = preserveLocalTitleState("receivable", [row], [{
    deduplication_key: row.deduplication_key,
    paid_amount_minor: 90000,
    balance_minor: 0,
    status: "baixado",
    counterparty_name: "Cliente",
    counterparty_doc: null,
    settlement_interest_minor: null,
    settlement_fine_minor: null,
    settlement_discount_minor: 10000,
    settlement_observation: "desconto negociado",
  }]);
  assert.equal(preserved.paid_amount_minor, 90000);
  assert.equal(preserved.balance_minor, 0);
  assert.equal(preserved.status, "baixado");
  assert.equal(preserved.settlement_discount_minor, 10000);
  assert.equal(preserved.settlement_observation, "desconto negociado");
});

test("A3: desconto integral (pago 0) continua quitado; fechamento por ausência reabre", () => {
  const row = openRow("payable");
  const [discounted] = preserveLocalTitleState("payable", [row], [{
    deduplication_key: row.deduplication_key,
    paid_amount_minor: 0,
    balance_minor: 0,
    status: "paid",
    counterparty_name: "Fornecedor",
    counterparty_doc: null,
    settlement_discount_minor: 100000,
  }]);
  assert.equal(discounted.balance_minor, 0);
  assert.equal(discounted.status, "paid");
  assert.equal(discounted.settlement_discount_minor, 100000);

  const [reopened] = preserveLocalTitleState("payable", [row], [{
    deduplication_key: row.deduplication_key,
    paid_amount_minor: 0,
    balance_minor: 0,
    status: "paid",
    counterparty_name: "Fornecedor",
    counterparty_doc: null,
  }]);
  assert.equal(reopened.balance_minor, 100000);
  assert.equal(reopened.status, "open");
});

test("A3: pago com juros/multa não é truncado no principal", () => {
  const row = openRow("receivable");
  const [preserved] = preserveLocalTitleState("receivable", [row], [{
    deduplication_key: row.deduplication_key,
    paid_amount_minor: 105500,
    balance_minor: 0,
    status: "baixado",
    counterparty_name: "Cliente",
    counterparty_doc: null,
    settlement_interest_minor: 4000,
    settlement_fine_minor: 1500,
    settlement_discount_minor: null,
  }]);
  assert.equal(preserved.paid_amount_minor, 105500);
  assert.equal(preserved.balance_minor, 0);
  assert.equal(preserved.status, "baixado");
  assert.equal(preserved.settlement_interest_minor, 4000);
  assert.equal(preserved.settlement_fine_minor, 1500);
});

test("A3: parcial local usa composição; componente do Omie sobrescreve o local", () => {
  const row = openRow("receivable");
  const [partial] = preserveLocalTitleState("receivable", [row], [{
    deduplication_key: row.deduplication_key,
    paid_amount_minor: 40000,
    balance_minor: 55000,
    status: "parcial",
    counterparty_name: "Cliente",
    counterparty_doc: null,
    settlement_discount_minor: 5000,
  }]);
  // 100000 - 5000 desconto - 40000 pago = 55000.
  assert.equal(partial.balance_minor, 55000);
  assert.equal(partial.status, "parcial");

  const settledRow = { ...row, status: "baixado", paid_amount_minor: 95000, balance_minor: 0, settlement_discount_minor: 5000 };
  const [fromOmie] = preserveLocalTitleState("receivable", [settledRow], [{
    deduplication_key: row.deduplication_key,
    paid_amount_minor: 90000,
    balance_minor: 0,
    status: "baixado",
    counterparty_name: "Cliente",
    counterparty_doc: null,
    settlement_discount_minor: 10000,
    settlement_interest_minor: 2000,
  }]);
  assert.equal(fromOmie.settlement_discount_minor, 5000);
  // Juros local não é apagado por listagem sem o campo.
  assert.equal(fromOmie.settlement_interest_minor, 2000);
});

test("A3: rota sync-titles lê componentes/status locais para preservar", () => {
  const sync = read("app/api/omie/sync-titles/route.ts");
  assert.match(sync, /settlement_interest_minor, settlement_fine_minor, settlement_discount_minor, settlement_observation/);
  assert.match(sync, /settlement_discount_minor: typeof record\.settlement_discount_minor/);
  assert.match(sync, /status: typeof record\.status/);
});
