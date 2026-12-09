import test from "node:test";
import assert from "node:assert/strict";
import { detectPendingCounterparties, normalizePartyName, extractDocumentCandidate } from "../lib/counterparty-detection";

test("flags counterparties from titles that are not registered", () => {
  const pending = detectPendingCounterparties(
    [{ name: "Padaria Estrela", document: null, direction: "receivable" }],
    []
  );
  assert.equal(pending.length, 1);
  assert.equal(pending[0].name, "Padaria Estrela");
  assert.equal(pending[0].suggestedType, "cliente");
});

test("does not flag counterparties already registered by document", () => {
  const pending = detectPendingCounterparties(
    [{ name: "ANY NAME", document: "04.252.011/0001-10", direction: "receivable" }],
    [{ legal_name: "Razao Social Diferente", document: "04252011000110" }]
  );
  assert.equal(pending.length, 0);
});

test("does not flag counterparties already registered by normalized name", () => {
  const pending = detectPendingCounterparties(
    [{ name: "SORVETERIA SABOR LTDA", document: null, direction: "receivable" }],
    [{ legal_name: "Sorveteria Sabor", document: null }]
  );
  assert.equal(pending.length, 0);
});

test("normalizePartyName strips accents, punctuation and corporate suffixes", () => {
  assert.equal(normalizePartyName("AÇAÍ & CIA. ALIMENTOS LTDA"), "acai");
  assert.equal(normalizePartyName("  Distribuidora   Pão   Quente  "), "distribuidora pao quente");
});

test("extractDocumentCandidate finds documents embedded in a name", () => {
  assert.equal(extractDocumentCandidate(null, "04.252.011/0001-10 SANDRO APARECIDO"), "04252011000110");
  assert.equal(extractDocumentCandidate("04.252.011/0001-10", null), "04252011000110");
  assert.equal(extractDocumentCandidate(null, "SORVETERIA SABOR"), null);
  assert.equal(extractDocumentCandidate(null, "49.367.152 SANDRO APARECIDO"), null);
});

test("aggregates repeated occurrences and picks dominant side", () => {
  const pending = detectPendingCounterparties(
    [
      { name: "Fornecedor XPTO", document: null, direction: "payable" },
      { name: "FORNECEDOR XPTO LTDA", document: null, direction: "payable" },
      { name: "Fornecedor Xpto", document: null, direction: "receivable" }
    ],
    []
  );
  assert.equal(pending.length, 1);
  assert.equal(pending[0].occurrences, 3);
  assert.equal(pending[0].suggestedType, "outros");
});

test("ignores generic placeholder names", () => {
  const pending = detectPendingCounterparties(
    [
      { name: "Cliente Não Identificado", document: null, direction: "receivable" },
      { name: "Fornecedor Não Identificado", document: null, direction: "payable" }
    ],
    []
  );
  assert.equal(pending.length, 0);
});

test("same document with different names collapses into one pending entry", () => {
  const pending = detectPendingCounterparties(
    [
      { name: "EMPRESA ALPHA LTDA", document: "11.222.333/0001-81", direction: "receivable" },
      { name: "ALPHA COMERCIO", document: "11.222.333/0001-81", direction: "payable" }
    ],
    []
  );
  assert.equal(pending.length, 1);
  assert.equal(pending[0].document, "11222333000181");
});

test("does not treat invalid CPF or CNPJ check digits as identity", () => {
  assert.equal(extractDocumentCandidate(null, "11.111.111/1111-11 EMPRESA TESTE"), null);
  assert.equal(extractDocumentCandidate("111.111.111-11", null), null);
});
