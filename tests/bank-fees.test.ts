import assert from "node:assert/strict";
import test from "node:test";
import { expectedFeeMinor, identifyBankFee } from "../lib/bank-fees";

test("identifica taxa PIX QR SafraPay e BoleCode Itaú", () => {
  assert.equal(identifyBankFee("TAR PIX QR CODE SAFRAPAY")?.operation, "pix_qr_code");
  assert.equal(identifyBankFee("TAR PIX QR LIQ BOLECODE ITAU UNIBANCO S A")?.institutionCode, "341");
  assert.equal(identifyBankFee("RESUMO VENDAS CARTAO CRED SAFRAPAY MASTER"), null);
  assert.equal(identifyBankFee("PIX RECEBIDO CLIENTE"), null);
});

test("taxa esperada: fixa, percentual, teto e observada", () => {
  assert.equal(expectedFeeMinor({ institutionCode: "886", operation: "pix_qr_code", feeKind: "fixed", feeAmountMinor: 15, feePercent: null, feeCapMinor: null }, 10000), 15);
  assert.equal(expectedFeeMinor({ institutionCode: "886", operation: "pix_qr_code", feeKind: "percent", feeAmountMinor: null, feePercent: 0.5, feeCapMinor: null }, 10000), 50);
  assert.equal(expectedFeeMinor({ institutionCode: "886", operation: "pix_qr_code", feeKind: "percent_with_cap", feeAmountMinor: null, feePercent: 0.5, feeCapMinor: 40 }, 10000), 40);
  assert.equal(expectedFeeMinor({ institutionCode: "886", operation: "pix_qr_code", feeKind: "observed", feeAmountMinor: null, feePercent: null, feeCapMinor: null }, 10000), null);
});
