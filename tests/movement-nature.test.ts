import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyMovementNature,
  isAggregateNature,
  summarizeMovementNatures
} from "../lib/movement-nature";

test("classifica as naturezas reais do extrato do Mundo do Sabor QA", () => {
  assert.equal(classifyMovementNature("TAR PIX QR CODE SAFRAPAY"), "tarifa_bancaria");
  assert.equal(classifyMovementNature("RESUMO VENDAS CARTAO CRED SAFRAPAY VISA 01.01.01/01-01"), "resumo_cartao");
  assert.equal(classifyMovementNature("SISPAG SALARIOS"), "lote_pagamento");
  assert.equal(classifyMovementNature("PAGAMENTO DE BOLETO DDA"), "lote_pagamento");
  assert.equal(classifyMovementNature("RENDIMENTOS REND PAGO APLIC AUT MAIS"), "rendimento");
  assert.equal(classifyMovementNature("PIX RECEBIDO SAFRAPAY ACAILANDIA"), "pix");
  assert.equal(classifyMovementNature("DEP CHEQUE APP N. 123"), "cheque");
  assert.equal(classifyMovementNature(""), "outro");
});

test("natureza agregada sai da fila título a título", () => {
  assert.equal(isAggregateNature("tarifa_bancaria"), true);
  assert.equal(isAggregateNature("resumo_cartao"), true);
  assert.equal(isAggregateNature("pix"), false);
  const summary = summarizeMovementNatures([
    "TAR PIX QR CODE SAFRAPAY",
    "TAR PIX QR CODE SAFRAPAY",
    "PIX RECEBIDO X"
  ]);
  assert.deepEqual(summary[0], { nature: "tarifa_bancaria", count: 2, aggregate: true });
});
