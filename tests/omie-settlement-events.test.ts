import assert from "node:assert/strict";
import test from "node:test";
import {
  assignSettlementEventKeys,
  classifyTitleSettlement,
  parseSettlementEvent,
  probeMovementShape,
  settlementEventCoverage,
  settlementWindowWithOverlap,
} from "../lib/omie/settlement-events";

// Forma aninhada provada no QA (detalhes/resumo, dDtPagamento na
// auditoria de 2026-12-29). Valores sintéticos.
const movement = {
  detalhes: {
    nCodTitulo: 123,
    cNatureza: "R",
    nJuros: 10.5,
    nMulta: 2,
    nDesconto: 0,
    dDtPagamento: "15/12/2026",
    dDtVencimento: "01/12/2026",
  },
  resumo: { nValPago: 1012.5, nValAberto: 0 },
};

test("evento nasce só de campo provado; total/principal/conta/forma null", () => {
  const event = parseSettlementEvent("receivable", movement);
  assert.ok(event);
  assert.equal(event.omieTitleId, 123);
  assert.equal(event.titleDedupKey, "omie:receivable:123");
  assert.equal(event.settlementDate, "2026-12-15");
  assert.equal(event.interestMinor, 1050);
  assert.equal(event.fineMinor, 200);
  assert.equal(event.discountMinor, 0);
  assert.equal(event.totalMinor, null);
  assert.equal(event.principalMinor, null);
  assert.equal(event.accountCode, null);
  assert.equal(event.paymentMethod, null);
  assert.equal(event.accumulatedPaidMinor, 101250);
  assert.ok(event.sourceFields.includes("detalhes.dDtPagamento"));
});

test("natureza divergente e movimento sem título não viram evento", () => {
  assert.equal(parseSettlementEvent("payable", movement), null);
  assert.equal(parseSettlementEvent("receivable", { detalhes: { cNatureza: "R" } }), null);
  assert.equal(parseSettlementEvent("receivable", null), null);
});

test("data de vencimento nunca vira data de baixa", () => {
  const event = parseSettlementEvent("receivable", {
    detalhes: { nCodTitulo: 7, cNatureza: "R", dDtVenc: "01/12/2026", dDtEmissao: "20/11/2026" },
    resumo: {},
  });
  assert.ok(event);
  assert.equal(event.settlementDate, null);
});

test("chave composta multiset: re-sync da janela reproduz as mesmas chaves", () => {
  const events = [movement, movement, { ...movement, detalhes: { ...movement.detalhes, nJuros: 1 } }]
    .map((m) => parseSettlementEvent("receivable", m))
    .filter((e) => e !== null);
  const first = assignSettlementEventKeys(events).map((e) => e.eventKey);
  const second = assignSettlementEventKeys(events).map((e) => e.eventKey);
  assert.deepEqual(first, second);
  assert.equal(new Set(first).size, 3);
  assert.ok(first[1].endsWith("#2"));
});

test("classificação: fecha, desconto integral, divergente, sem evento", () => {
  assert.equal(classifyTitleSettlement({
    amountMinor: 100000, paidMinor: 101250, interestMinor: 1050, fineMinor: 200,
    discountMinor: 0, hasEvent: true,
  }), "fecha");
  // Padrão QA 2026-12-29: desconto = principal, caixa 0.
  assert.equal(classifyTitleSettlement({
    amountMinor: 50000, paidMinor: 50000, interestMinor: 0, fineMinor: 0,
    discountMinor: 50000, hasEvent: true,
  }), "desconto_integral");
  assert.equal(classifyTitleSettlement({
    amountMinor: 100000, paidMinor: 99900, interestMinor: 0, fineMinor: 0,
    discountMinor: 0, hasEvent: true,
  }), "divergente");
  assert.equal(classifyTitleSettlement({
    amountMinor: 100000, paidMinor: 100000, interestMinor: null, fineMinor: null,
    discountMinor: null, hasEvent: false,
  }), "sem_evento");
});

test("cobertura conta título distinto e nomeia cada classe", () => {
  const titles = [
    { omieTitleId: 123, amountMinor: 100000, paidMinor: 101250, interestMinor: 1050, fineMinor: 200, discountMinor: 0 },
    { omieTitleId: 124, amountMinor: 50000, paidMinor: 50000, interestMinor: 0, fineMinor: 0, discountMinor: 50000 },
    { omieTitleId: 125, amountMinor: 70000, paidMinor: 70000, interestMinor: null, fineMinor: null, discountMinor: null },
  ];
  const events = [movement, {
    detalhes: { nCodTitulo: 124, cNatureza: "R", nDesconto: 500, dDtPagamento: "16/12/2026" },
    resumo: { nValPago: 500, nValAberto: 0 },
  }].map((m) => parseSettlementEvent("receivable", m)).filter((e) => e !== null);
  const coverage = settlementEventCoverage(titles, events);
  assert.equal(coverage.settledTitles, 3);
  assert.equal(coverage.titlesWithEvent, 2);
  assert.equal(coverage.titlesWithoutEvent, 1);
  assert.equal(coverage.compositionCloses, 1);
  assert.equal(coverage.fullDiscount, 1);
  assert.equal(coverage.compositionDivergent, 0);
  assert.equal(coverage.eventsWithDate, 2);
});

test("janela incremental relê overlap antes do watermark", () => {
  assert.deepEqual(settlementWindowWithOverlap("2026-12-29", "2026-12-31", 7), {
    de: "22/12/2026",
    ate: "31/12/2026",
  });
});

test("probe devolve nomes/tipos e candidatos, nunca valores", () => {
  const probe = probeMovementShape([movement, movement]);
  assert.equal(probe.movements, 2);
  assert.equal(probe.titles, 1);
  assert.equal(probe.movementsPerTitle["2"], 1);
  assert.equal(probe.keysByPart.detalhes.nJuros, "number");
  assert.equal(probe.keysByPart.detalhes.dDtPagamento, "string");
  assert.ok(probe.candidates.resumo.includes("nValPago"));
  assert.ok(!JSON.stringify(probe).includes("1012"));
});
