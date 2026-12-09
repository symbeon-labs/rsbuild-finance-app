import assert from "node:assert/strict";
import test from "node:test";
import { parseOfx } from "../lib/finance";
import { buildOfxDeduplicationIdentity } from "../lib/finance-persistence";

test("parseOfx accepts Brazilian comma-decimal amounts and balances used by Bradesco OFX", () => {
  const sampleBradesco = `
OFXHEADER:100
DATA:OFXSGML
<OFX>
<BANKMSGSRSV1>
<STMTTRNRS>
<STMTRS>
<CURDEF>BRL
<BANKACCTFROM>
<BANKID>0237
<ACCTID>31792
<ACCTTYPE>CHECKING
</BANKACCTFROM>
<BANKTRANLIST>
<DTSTART>20261202120000
<DTEND>20261202120000
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261113120000
<TRNAMT>0,07
<FITID>N10132
<MEMO>RENTAB.INVEST FACILCRED*
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261113120000
<TRNAMT>-183,60
<FITID>N10146
<MEMO>TARIFA BANCARIA Max Empresarial 1
</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL>
<BALAMT>795,18
<DTASOF>00000000
</LEDGERBAL>
</STMTRS>
</STMTTRNRS>
</BANKMSGSRSV1>
</OFX>`;

  const result = parseOfx(sampleBradesco, "Bradesco_02122026_111337.OFX");
  assert.equal(result.errors.length, 0);
  assert.equal(result.records.length, 2);
  assert.equal(result.metadata?.balance, 795.18);
  assert.equal(result.records[0]?.amount, 0.07);
  assert.equal(result.records[0]?.direction, "entrada");
  assert.equal(result.records[1]?.amount, 183.6);
  assert.equal(result.records[1]?.direction, "saída");
});

test("buildOfxDeduplicationIdentity prevents cross-account FITID collisions across CNPJs while staying idempotent per account", () => {
  const alsKey = buildOfxDeduplicationIdentity({
    institutionCode: "0341",
    institutionName: "Itaú Unibanco",
    accountNumber: "7421996567",
    sourceRecordId: "20261103001",
    date: "2026-11-03",
    amountMinor: 150000,
    direction: "entrada"
  });

  const csnKey = buildOfxDeduplicationIdentity({
    institutionCode: "0341",
    institutionName: "Itaú Unibanco",
    accountNumber: "7421992053",
    sourceRecordId: "20261103001",
    date: "2026-11-03",
    amountMinor: 150000,
    direction: "entrada"
  });

  const alsRepeatKey = buildOfxDeduplicationIdentity({
    institutionCode: "0341",
    institutionName: "Itaú Unibanco",
    accountNumber: "7421996567",
    sourceRecordId: "20261103001",
    date: "2026-11-03",
    amountMinor: 150000,
    direction: "entrada"
  });

  assert.notEqual(alsKey, csnKey);
  assert.equal(alsKey, alsRepeatKey);
});
