import test from "node:test";
import assert from "node:assert/strict";
import { guardStatementImport } from "../lib/import-guard";

const ofx = `<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><BANKID>422</BANKID><ACCTID>588764-1</ACCTID></BANKACCTFROM><BANKTRANLIST>
<STMTTRN><TRNTYPE>CREDIT</TRNTYPE><DTPOSTED>20261103120000</DTPOSTED><TRNAMT>100.00</TRNAMT><FITID>A1</FITID><NAME>VENDA</NAME></STMTTRN>
<STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261104120000</DTPOSTED><TRNAMT>-40.00</TRNAMT><FITID>A2</FITID><NAME>TARIFA</NAME></STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

test("prévia mostra banco, período, quantidade e total", () => {
  const r = guardStatementImport({ fileName: "safra.ofx", text: ofx, folderBank: "Safra", folderMonth: "2026-11" });
  assert.equal(r.ok, true); assert.equal(r.preview.count, 2);
  assert.equal(r.preview.net, 60); assert.match(r.preview.bankName, /Safra/i);
});
test("banco divergente bloqueia", () => {
  const r = guardStatementImport({ fileName: "safra.ofx", text: ofx, folderBank: "Itaú", folderMonth: "2026-11" });
  assert.equal(r.ok, false); assert.match(r.errors.join(" "), /Banco divergente/);
});
test("competência divergente bloqueia", () => {
  const r = guardStatementImport({ fileName: "safra.ofx", text: ofx, folderBank: "Safra", folderMonth: "2026-10" });
  assert.equal(r.ok, false); assert.match(r.errors.join(" "), /Competência divergente/);
});
test("duplicado por hash e identidade bloqueia", () => {
  const r = guardStatementImport({ fileName: "safra.ofx", text: ofx, folderBank: "Safra", folderMonth: "2026-11", fileSha256: "abc", existingSha256: ["abc"], existingIdentities: ["A1"] });
  assert.equal(r.ok, false); assert.match(r.errors.join(" "), /duplicado/i);
});
