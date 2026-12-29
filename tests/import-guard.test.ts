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

import { summarizeImportPreview } from "../lib/import-guard";
import type { FinancialRecord } from "../lib/finance";

const record = (over: Partial<FinancialRecord>): FinancialRecord => ({
  id: "x", date: "2026-11-03", description: "VENDA", amount: 100,
  direction: "entrada", category: "Não classificado", source: "OFX",
  status: "pendente", sourceRecordId: "A1", bankCode: "0422", ...over
});

test("prévia de extrato já importado sinaliza 0 novos", () => {
  const pending = [record({}), record({ sourceRecordId: "A2", amount: 40, direction: "saída" })];
  const existing = [record({ bankCode: "422" }), record({ sourceRecordId: "A2", amount: 40, direction: "saída", bankCode: "422" })];
  assert.deepEqual(summarizeImportPreview(pending, existing), {
    total: 2, newCount: 0, duplicateCount: 2, allDuplicates: true
  });
});

test("prévia parcial separa novos de duplicados e FITID novo não é duplicado por tupla", () => {
  const pending = [record({}), record({ sourceRecordId: "A9" })];
  const existing = [record({ bankCode: "422" })];
  const summary = summarizeImportPreview(pending, existing);
  assert.equal(summary.newCount, 1);
  assert.equal(summary.duplicateCount, 1);
  assert.equal(summary.allDuplicates, false);
});

test("prévia: FITID deslocado com conteúdo exato é duplicado (Safra)", () => {
  const pending = [record({ sourceRecordId: "DESLOCADO-9" })];
  const existing = [record({ sourceRecordId: "ORIGINAL-1", bankCode: "422" })];
  assert.deepEqual(summarizeImportPreview(pending, existing), {
    total: 1, newCount: 0, duplicateCount: 1, allDuplicates: true
  });
});

test("prévia multiset: repetido legítimo além da base segue novo", () => {
  const pending = [record({ sourceRecordId: "T1" }), record({ sourceRecordId: "T2" })];
  const existing = [record({ sourceRecordId: "T0", bankCode: "422" })];
  const summary = summarizeImportPreview(pending, existing);
  assert.equal(summary.duplicateCount, 1);
  assert.equal(summary.newCount, 1);
  const both = summarizeImportPreview(pending, [
    record({ sourceRecordId: "T0", bankCode: "422" }),
    record({ sourceRecordId: "T9", bankCode: "422" })
  ]);
  assert.equal(both.duplicateCount, 2);
  assert.equal(both.newCount, 0);
});

test("prévia: FITID exato tem prioridade sobre conteúdo, em qualquer ordem", () => {
  const pending = [record({ sourceRecordId: "A9" }), record({})];
  const existing = [record({ bankCode: "422" })];
  const summary = summarizeImportPreview(pending, existing);
  assert.equal(summary.duplicateCount, 1);
  assert.equal(summary.newCount, 1);
});
