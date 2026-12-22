import assert from "node:assert/strict";
import test from "node:test";
import {
  buildFeeScheduleGovernanceRow,
  expectedFeeMinor,
  identifyBankFee,
  isContractedSchedule,
  parseContractedPercent
} from "../lib/bank-fees";

const contracted = { source: "contract" as const };

test("identifica taxa PIX QR SafraPay e BoleCode Itaú", () => {
  assert.equal(identifyBankFee("TAR PIX QR CODE SAFRAPAY")?.operation, "pix_qr_code");
  assert.equal(identifyBankFee("TAR PIX QR LIQ BOLECODE ITAU UNIBANCO S A")?.institutionCode, "341");
  assert.equal(identifyBankFee("RESUMO VENDAS CARTAO CRED SAFRAPAY MASTER"), null);
  assert.equal(identifyBankFee("PIX RECEBIDO CLIENTE"), null);
});

test("taxa esperada só com regra contratada: fixa, percentual, teto", () => {
  assert.equal(expectedFeeMinor({ institutionCode: "886", operation: "pix_qr_code", feeKind: "fixed", feeAmountMinor: 15, feePercent: null, feeCapMinor: null, ...contracted }, 10000), 15);
  assert.equal(expectedFeeMinor({ institutionCode: "886", operation: "pix_qr_code", feeKind: "percent", feeAmountMinor: null, feePercent: 0.5, feeCapMinor: null, ...contracted }, 10000), 50);
  assert.equal(expectedFeeMinor({ institutionCode: "886", operation: "pix_qr_code", feeKind: "percent_with_cap", feeAmountMinor: null, feePercent: 0.5, feeCapMinor: 40, ...contracted }, 10000), 40);
});

test("observed/manual/sem source nunca confere, mesmo com percentual presente", () => {
  const percent = { institutionCode: "886", operation: "pix_qr_code", feeKind: "percent" as const, feeAmountMinor: null, feePercent: 0.99, feeCapMinor: null };
  assert.equal(expectedFeeMinor({ ...percent, source: "observed" }, 10000), null);
  assert.equal(expectedFeeMinor({ ...percent, source: "manual" }, 10000), null);
  assert.equal(expectedFeeMinor(percent, 10000), null);
  assert.equal(isContractedSchedule({ ...percent, source: "observed" }), false);
  assert.equal(isContractedSchedule({ ...percent, feePercent: null, ...contracted }), false);
  assert.equal(isContractedSchedule({ ...percent, feePercent: 0, ...contracted }), false);
  assert.equal(isContractedSchedule({ ...percent, ...contracted }), true);
});

test("percentual contratado: parse pt-BR e rejeição sem inventar taxa", () => {
  assert.equal(parseContractedPercent("0,99"), 0.99);
  assert.equal(parseContractedPercent("0.99%"), 0.99);
  assert.equal(parseContractedPercent(1.5), 1.5);
  assert.equal(parseContractedPercent(""), null);
  assert.equal(parseContractedPercent("abc"), null);
  assert.equal(parseContractedPercent("0"), null);
  assert.equal(parseContractedPercent("-0,5"), null);
  assert.equal(parseContractedPercent("101"), null);
  assert.equal(parseContractedPercent("0,12345"), null);
  assert.equal(parseContractedPercent(null), null);
});

test("governança: percentual informado vira contracted; limpar volta a observed", () => {
  const row = buildFeeScheduleGovernanceRow({
    institutionCode: "886",
    operation: "pix_qr_code",
    feePercent: "0,99"
  });
  assert.deepEqual(
    { fee_kind: row?.fee_kind, fee_percent: row?.fee_percent, source: row?.source },
    { fee_kind: "percent", fee_percent: 0.99, source: "contract" }
  );
  const cleared = buildFeeScheduleGovernanceRow({
    institutionCode: "886",
    operation: "pix_qr_code",
    feePercent: null
  });
  assert.deepEqual(
    { fee_kind: cleared?.fee_kind, fee_percent: cleared?.fee_percent, source: cleared?.source },
    { fee_kind: "observed", fee_percent: null, source: "observed" }
  );
  assert.equal(
    buildFeeScheduleGovernanceRow({ institutionCode: "886", operation: "pix_qr_code", feePercent: "xyz" }),
    null
  );
  assert.equal(
    buildFeeScheduleGovernanceRow({ institutionCode: "999", operation: "pix_qr_code", feePercent: "0,99" }),
    null
  );
  assert.equal(
    buildFeeScheduleGovernanceRow({ institutionCode: "000", operation: "tarifa_generica", feePercent: "0,99" }),
    null
  );
});
