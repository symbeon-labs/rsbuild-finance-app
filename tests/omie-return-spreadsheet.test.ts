import assert from "node:assert/strict";
import test from "node:test";
import {
  buildReturnPreview,
  classifyReturnItems,
  fillReturnTemplate,
  isoToBrDate,
  missingRequired,
  returnRowCells,
  unexplainedDivergenceMinor,
  type ReturnDecisionItem,
} from "../lib/omie/return-spreadsheet";
import { mapOmieTitle, parseOmieInstallment } from "../lib/omie/title-sync";
import { loadReturnTemplate } from "../lib/omie/templates";

const base: ReturnDecisionItem = {
  decisionKey: "settlement:1",
  side: "receivable",
  kind: "baixa",
  counterpartyName: "Cliente Exemplo LTDA",
  counterpartyDoc: "12.345.678/0001-90",
  category: "Clientes - Revenda de Mercadoria",
  bankAccount: "Safra · 1234",
  amountMinor: 341643,
  issueDate: "2026-12-03",
  registrationDate: "2026-12-03",
  dueDate: "2026-12-03",
  forecastDate: null,
  settlementDate: "2026-12-03",
  settlementAmountMinor: 341643,
  interestMinor: null,
  fineMinor: null,
  discountMinor: null,
  reconciliationDate: "2026-12-23",
  observation: null,
  documentType: null,
  documentNumber: "00056107",
  installmentNumber: 1,
  installmentCount: 1,
  integrationCode: "9747415250",
};

test("obrigatório faltando vira exceção nomeada, nunca valor inventado", () => {
  assert.deepEqual(missingRequired(base), []);
  assert.deepEqual(
    missingRequired({ ...base, registrationDate: null }),
    ["Data de Registro *"]);
  assert.deepEqual(
    missingRequired({ ...base, category: "1.01.03", bankAccount: "1816838587" }),
    ["Categoria *", "Conta Corrente *"]);
  assert.deepEqual(
    missingRequired({ ...base, counterpartyName: "Omie 123" }),
    ["Cliente *"]);
  const preview = buildReturnPreview([{ ...base, registrationDate: null }]);
  assert.equal(preview.sides.receivable.rows, 0);
  assert.equal(preview.sides.receivable.exceptions.length, 1);
});

test("conferência de liquidado não vira linha e re-gerar não duplica", () => {
  const conferencia = { ...base, decisionKey: "decision:9", kind: "conferencia" as const };
  const classified = classifyReturnItems([base, base, conferencia]);
  assert.equal(classified.valid.length, 1);
  assert.equal(classified.duplicatesRemoved, 1);
  assert.equal(classified.excludedConferences.length, 1);
  const preview = buildReturnPreview([base, conferencia]);
  assert.equal(preview.sides.receivable.rows, 1);
  assert.equal(preview.sides.receivable.excludedConferences, 1);
  assert.equal(preview.sides.receivable.totalAmountMinor, 341643);
});

test("linha no formato oficial: datas dd/mm/aaaa e valores ao centavo", () => {
  assert.equal(isoToBrDate("2026-12-03"), "03/12/2026");
  const cells = returnRowCells(base);
  assert.equal(cells.length, 41);
  assert.equal(cells[0], "9747415250");
  assert.equal(cells[4], 3416.43);
  assert.equal(cells[8], "03/12/2026"); // Data de Registro
  assert.equal(cells[12], 3416.43); // Valor do Recebimento
  assert.equal(cells[16], "23/12/2026"); // Data de Conciliação (coluna R)
  const payable = returnRowCells({ ...base, side: "payable" });
  assert.equal(payable.length, 61);
  // Código de integração acima de 20 não é truncado: fica vazio.
  assert.equal(returnRowCells({ ...base, integrationCode: "x".repeat(21) })[0], null);
});

test("template oficial preservado: abas, cabeçalho e Config intactos", () => {
  for (const side of ["payable", "receivable"] as const) {
    const template = loadReturnTemplate(side);
    const filled = fillReturnTemplate(template, [{ ...base, side }]);
    const text = filled.toString("latin1");
    assert.ok(filled.length > 1000);
    assert.ok(text.includes("xl/worksheets/sheet1.xml"));
    assert.ok(text.includes("xl/worksheets/sheet2.xml"), "aba Config preservada");
    assert.ok(text.includes("xl/styles.xml"), "estilos preservados");
  }
});

test("extração mapeia campos da planilha e parcela estruturada", () => {
  assert.deepEqual(parseOmieInstallment("002/003"), { number: 2, count: 3 });
  assert.equal(parseOmieInstallment("1"), null);
  const row = mapOmieTitle("org-1", "receivable", {
    codigo_lancamento_omie: 77,
    codigo_cliente_fornecedor: 45,
    numero_documento: "00056107",
    numero_parcela: "001/001",
    data_vencimento: "03/12/2026",
    data_emissao: "03/12/2026",
    data_registro: "04/12/2026",
    data_previsao: "05/12/2026",
    valor_documento: 3416.43,
    status_titulo: "RECEBIDO",
    codigo_categoria: "1.01.03",
    codigo_tipo_documento: "NF",
    id_conta_corrente: 9661820756,
    observacao: "obs do título",
    recebimento: {
      valor: 3400, juros: 10.5, multa: 5, desconto: 31.93,
      data: "03/12/2026", observacao: "obs da baixa",
    },
  }, new Map([[45, "Cliente Exemplo"]]), {
    categoryNames: new Map([["1.01.03", "Clientes - Revenda"]]),
    accountNames: new Map([[9661820756, "Safra · 1234"]]),
  });
  assert.equal(row?.registration_date, "2026-12-04");
  assert.equal(row?.forecast_date, "2026-12-05");
  assert.equal(row?.document_type_code, "NF");
  assert.equal(row?.category, "Clientes - Revenda");
  assert.equal(row?.category_code, "1.01.03");
  assert.equal(row?.bank_account, "Safra · 1234");
  assert.equal(row?.bank_account_code, 9661820756);
  assert.equal(row?.omie_observation, "obs do título");
  assert.equal(row?.installment_number, 1);
  assert.equal(row?.settlement_interest_minor, 1050);
  assert.equal(row?.settlement_fine_minor, 500);
  assert.equal(row?.settlement_discount_minor, 3193);
  assert.equal(row?.settlement_observation, "obs da baixa");
});

import {
  captureCoverage,
  captureSignals,
  OMIE_CAPTURE_LAYERS,
} from "../lib/omie/capture-filters";
import { fetchOpenOmieTitles } from "../lib/omie/title-sync";

test("filtros de captura: cobertura real mapeados/necessários, lacuna não conta", () => {
  const coverage = captureCoverage();
  // Lote 5: somar mapeados+lacunas era tautológico (sempre 100%).
  assert.equal(coverage.mappedPercent, Math.round((coverage.mappedFields / coverage.neededFields) * 100));
  assert.ok(coverage.mappedPercent < 100, "há lacunas, cobertura real abaixo de 100");
  assert.ok(coverage.mappedFields > 0);
  assert.ok(coverage.gapFields > 0, "lacunas existem e são declaradas");
  for (const layer of coverage.layers) {
    assert.equal(layer.mappedPercent, Math.round((layer.mappedFields / layer.neededFields) * 100), layer.id);
    for (const gap of layer.gaps) assert.ok(gap.gapNote, `${layer.id}:${gap.field}`);
  }
  // Consultas auxiliares declaradas: categorias, contas, contrapartes.
  const calls = OMIE_CAPTURE_LAYERS.flatMap((layer) => layer.methods.map((m) => m.call));
  for (const call of ["ListarContasPagar", "ListarContasReceber", "ListarClientes", "ListarCategorias", "ListarContasCorrentes"]) {
    assert.ok(calls.includes(call), call);
  }
  // exibir_obs faz parte do filtro de captura dos títulos.
  const titleLayers = OMIE_CAPTURE_LAYERS.filter((layer) =>
    layer.methods.some((method) =>
      method.call === "ListarContasPagar" || method.call === "ListarContasReceber"));
  for (const layer of titleLayers) {
    for (const method of layer.methods) assert.equal(method.params.exibir_obs, "S");
  }
});

test("sinalização: campo necessário vazio/cru vira aviso contável", () => {
  const row = mapOmieTitle("org-1", "payable", {
    codigo_lancamento_omie: 1,
    codigo_cliente_fornecedor: 999,
    data_vencimento: "31/12/2026",
    valor_documento: 100,
    status_titulo: "A VENCER",
    codigo_categoria: "2.01",
    id_conta_corrente: 12345,
  }, new Map());
  assert.ok(row);
  const signals = captureSignals([row]);
  const warned = signals.filter((signal) => signal.warning).map((signal) => signal.field);
  assert.deepEqual(warned.sort(), ["bank_account", "category", "counterparty_name", "registration_date"]);
});

test("sincronização pede exibir_obs=S na listagem de títulos", async () => {
  const params: Array<Record<string, unknown>> = [];
  const fetchImpl = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { call: string; param: Array<Record<string, unknown>> };
    params.push(...body.param);
    return new Response(JSON.stringify({
      total_de_registros: 0, total_de_paginas: 1, conta_pagar_cadastro: [],
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  await fetchOpenOmieTitles(
    { appKey: "app-key-teste", appSecret: "app-secret-teste" },
    "org-1", "payable", new Map(), fetchImpl as never);
  assert.equal(params[0]?.exibir_obs, "S");
});

test("exceção diz o motivo acionável: sem vínculo x campo faltando", () => {
  const semVinculo = classifyReturnItems([{
    ...base, titleLinked: false, counterpartyName: null, category: null,
    bankAccount: null, amountMinor: 0, registrationDate: null, dueDate: null,
  }]);
  assert.match(semVinculo.exceptions[0].reason, /sem título Omie vinculado/);
  const semRegistro = classifyReturnItems([{ ...base, titleLinked: true, registrationDate: null }]);
  assert.match(semRegistro.exceptions[0].reason, /Título vinculado, mas sem Data de Registro/);
});

test("divergência conta × baixa sem desconto vira alerta nomeado, tarifa não vira desconto", () => {
  const divergente = { ...base, amountMinor: 32922, settlementAmountMinor: 27756 };
  assert.equal(unexplainedDivergenceMinor(divergente), 5166);
  assert.equal(unexplainedDivergenceMinor({ ...divergente, discountMinor: 5166 }), 0);
  assert.equal(unexplainedDivergenceMinor(base), 0);
  const preview = buildReturnPreview([divergente]);
  assert.equal(preview.sides.receivable.rows, 1);
  assert.equal(preview.sides.receivable.totalAmountMinor, 32922);
  assert.equal(preview.sides.receivable.totalSettlementMinor, 27756);
  assert.equal(preview.sides.receivable.warnings.length, 1);
  assert.equal(preview.sides.receivable.warnings[0].unexplainedMinor, 5166);
});

import {
  buildReturnObservation,
  exactOmieAccountName,
  RETURN_IMPORT_DUPLICATE_WARNING,
  spreadsheetCounterpartyKey,
} from "../lib/omie/return-spreadsheet";
import { readFileSync } from "node:fs";

test("retorno usa conta exata, CNPJ como chave e integração real", () => {
  assert.equal(exactOmieAccountName("SafraPay Maquineta · 886"), "SafraPay Maquineta");
  assert.equal(exactOmieAccountName("SafraPay Maquineta"), "SafraPay Maquineta");
  assert.equal(spreadsheetCounterpartyKey(base), "12.345.678/0001-90");
  const cells = returnRowCells({
    ...base,
    bankAccount: "SafraPay Maquineta · 886",
    integrationCode: null,
    observation: "Conciliação RSBUILD: PIX RECEBIDO SAFRAPAY",
  });
  assert.equal(cells[0], null, "sem codigo_lancamento_integracao, B fica vazio");
  assert.equal(cells[1], "12.345.678/0001-90");
  assert.equal(cells[3], "SafraPay Maquineta");
  assert.match(String(cells[17]), /PIX RECEBIDO SAFRAPAY/);
  const mapped = mapOmieTitle("org-1", "receivable", {
    codigo_lancamento_omie: 9746114100,
    codigo_lancamento_integracao: "EXT-123",
    data_vencimento: "30/12/2026",
    valor_documento: 555.91,
    status_titulo: "RECEBIDO",
  }, new Map());
  assert.equal(mapped?.source_reference, "9746114100");
  assert.equal(mapped?.integration_code, "EXT-123");
  const route = readFileSync("app/api/omie/return-spreadsheet/route.ts", "utf8");
  assert.match(route, /integrationCode: text\(t\.integration_code\)/);
  assert.doesNotMatch(route, /integrationCode: text\(t\.source_reference\)/);
});

test("observação carrega trilha e prévia avisa duplicidade da importação", () => {
  const observation = buildReturnObservation({
    movementDescription: "PIX RECEBIDO SAFRAPAY 12.345.678/0001-90",
    movementDate: "2026-11-30",
    movementAccount: "Banco Safra · conta 588764-1",
    counterpartyName: "ACAILANDIA COMERCIO DE LANCHES E SOBREMESAS LTDA",
    counterpartyDoc: "12.345.678/0001-90",
    justification: "valor exato e CNPJ conferido",
    actorLabel: "Neo Sh1w4 · CTO",
    confirmedAt: "2026-12-31",
    decisionKey: "settlement:abc",
  });
  assert.match(observation ?? "", /PIX RECEBIDO SAFRAPAY/);
  assert.match(observation ?? "", /Banco Safra/);
  assert.match(observation ?? "", /Neo Sh1w4 · CTO/);
  assert.match(observation ?? "", /settlement:abc/);
  assert.match(buildReturnPreview([base]).importWarning, /pode criar um título novo/);
  assert.match(RETURN_IMPORT_DUPLICATE_WARNING, /não confirme a importação/);
  const panel = readFileSync(
    "app/components/finance/return-spreadsheet-panel.tsx", "utf8");
  assert.match(panel, /preview\?\.importWarning/);
});
