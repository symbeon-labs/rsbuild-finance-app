import test from "node:test";
import assert from "node:assert/strict";
import { encodeWindows1252 } from "../lib/windows-1252";

test("Windows-1252 codifica acentos e símbolos nos bytes corretos", () => {
  assert.deepEqual([...encodeWindows1252("Ação – €")], [0x41, 0xe7, 0xe3, 0x6f, 0x20, 0x96, 0x20, 0x80]);
});

test("Windows-1252 rejeita caracteres sem representação em vez de corromper o arquivo", () => {
  assert.throws(() => encodeWindows1252("Conta 😀"), /U\+1F600/);
});

import { generateOmieOfx, type FinancialRecord } from "../lib/finance";

test("generateOmieOfx preserva acentos ao serializar o arquivo em Windows-1252", () => {
  const record: FinancialRecord = {
    id: "fixture-1",
    date: "2026-11-28",
    description: "Ação – taxa de operação",
    amount: 12.34,
    direction: "entrada",
    category: "Receita",
    source: "QA",
    status: "pendente",
    bankCode: "341",
    accountId: "12345",
    accountType: "CHECKING"
  };
  const ofx = generateOmieOfx([record]);
  const bytes = encodeWindows1252(ofx);
  const decoded = new TextDecoder("windows-1252").decode(bytes);
  assert.match(decoded, /CHARSET:1252/);
  assert.match(decoded, /Ação/);
  assert.match(decoded, /taxa de operação/);
  assert.equal(bytes.includes(0x96), true);
  assert.equal(bytes.includes(0xe7), true);
  assert.equal(bytes.includes(0xe3), true);
});
