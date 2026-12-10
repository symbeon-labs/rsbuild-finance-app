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


test("buildOfxDeduplicationIdentity canonicalizes bank codes with leading zeroes", () => {
  const base = {
    institutionName: "Itaú Unibanco",
    accountNumber: "7421-996567",
    sourceRecordId: "FITID-42",
    date: "2026-11-03",
    amountMinor: 150000,
    direction: "entrada"
  };
  const padded = buildOfxDeduplicationIdentity({ ...base, institutionCode: "0341" });
  const canonical = buildOfxDeduplicationIdentity({ ...base, institutionCode: "341" });
  assert.equal(padded, canonical);
});

test("buildOfxDeduplicationIdentity uses selected account UUID only as a separate fallback scope", () => {
  const base = {
    institutionCode: "341",
    sourceRecordId: "FITID-43",
    date: "2026-11-03",
    amountMinor: 150000,
    direction: "entrada"
  };
  const accountA = buildOfxDeduplicationIdentity({ ...base, accountScopeId: "11111111-1111-4111-8111-111111111111" });
  const accountARepeat = buildOfxDeduplicationIdentity({ ...base, accountScopeId: "11111111-1111-4111-8111-111111111111" });
  const accountB = buildOfxDeduplicationIdentity({ ...base, accountScopeId: "22222222-2222-4222-8222-222222222222" });
  assert.equal(accountA, accountARepeat);
  assert.notEqual(accountA, accountB);
});

test("OFX account number remains authoritative when an assisted account is also selected", () => {
  const base = {
    institutionCode: "341",
    accountNumber: "7421996567",
    sourceRecordId: "FITID-44",
    date: "2026-11-03",
    amountMinor: 150000,
    direction: "entrada"
  };
  const withoutSelection = buildOfxDeduplicationIdentity(base);
  const withSelection = buildOfxDeduplicationIdentity({
    ...base,
    accountScopeId: "11111111-1111-4111-8111-111111111111"
  });
  assert.equal(withoutSelection, withSelection);
});
