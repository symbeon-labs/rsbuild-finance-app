import assert from "node:assert/strict";
import test from "node:test";
import {
  diffPricePage,
  filterVerdict,
  hashPriceFingerprint,
  probeShape,
  removedCodes,
  type PriceFingerprint,
} from "../lib/omie/price-dry-diff";

const row = (code: string, price: number | null, cmc: number | null, last: number | null): PriceFingerprint => ({
  omie_code: code, unit_price_minor: price, cost_cmc_minor: cmc, last_purchase_minor: last,
});

test("hash é determinístico e muda com preço/custo", () => {
  assert.equal(hashPriceFingerprint(row("A", 100, 50, null)), hashPriceFingerprint(row("A", 100, 50, null)));
  assert.notEqual(hashPriceFingerprint(row("A", 100, 50, null)), hashPriceFingerprint(row("A", 101, 50, null)));
  assert.notEqual(hashPriceFingerprint(row("A", 100, null, null)), hashPriceFingerprint(row("A", 100, 0, null)));
});

test("diff de página nomeia alterado, novo e inalterado sem campo ausente virar mudança", () => {
  const local = new Map([
    ["A", row("A", 100, 50, 40)],
    ["B", row("B", 200, 90, null)],
  ]);
  const remote = [row("A", 110, null, null), row("B", 200, null, null), row("C", 300, null, null)];
  const diff = diffPricePage(local, remote, ["unit_price_minor"]);
  assert.equal(diff.changed.length, 1);
  assert.equal(diff.changed[0].omieCode, "A");
  assert.deepEqual(diff.changed[0].fields, ["unit_price_minor"]);
  assert.equal(diff.changed[0].before.unit_price_minor, 100);
  assert.equal(diff.changed[0].after.unit_price_minor, 110);
  assert.deepEqual(diff.newCodes, ["C"]);
  assert.equal(diff.unchanged, 1);
  assert.deepEqual(diff.seenCodes, ["A", "B", "C"]);
});

test("diff de custo compara CMC e última compra, null honesto", () => {
  const local = new Map([["A", row("A", 100, 50, 40)]]);
  const diff = diffPricePage(local, [row("A", null, 55, null)], ["cost_cmc_minor", "last_purchase_minor"]);
  assert.deepEqual(diff.changed[0].fields, ["cost_cmc_minor", "last_purchase_minor"]);
});

test("removidos só quem a varredura não viu", () => {
  assert.deepEqual(removedCodes(["A", "B", "C"], ["A", "C", "C"]), ["B"]);
  assert.deepEqual(removedCodes(["A"], ["A"]), []);
});

test("probeShape só nomes/tipos e nomeia campo de data", () => {
  const shape = probeShape(
    { total_de_registros: 2120, total_de_paginas: 22, produto_servico_cadastro: [{ codigo: "X", valor_unitario: 1.5, data_alteracao: "01/01/2026" }] },
    "produto_servico_cadastro"
  );
  assert.equal(shape.totalRecords, 2120);
  assert.equal(shape.totalPages, 22);
  assert.deepEqual(shape.dateLikeFields, ["data_alteracao"]);
  assert.ok(shape.itemFields.every((field) => !("value" in field)));
});

test("veredito do filtro nunca prova por esperança", () => {
  assert.equal(filterVerdict({ unfilteredTotal: 2120, filteredTotal: 12, filteredError: false }), "proven");
  assert.equal(filterVerdict({ unfilteredTotal: 2120, filteredTotal: 2120, filteredError: false }), "ignored_or_inconclusive");
  assert.equal(filterVerdict({ unfilteredTotal: 2120, filteredTotal: null, filteredError: true }), "rejected");
  assert.equal(filterVerdict({ unfilteredTotal: null, filteredTotal: 0, filteredError: false }), "ignored_or_inconclusive");
});
