import test from "node:test";
import assert from "node:assert/strict";
import { encodeWindows1252 } from "../lib/windows-1252";

test("Windows-1252 codifica acentos e símbolos nos bytes corretos", () => {
  assert.deepEqual([...encodeWindows1252("Ação – €")], [0x41, 0xe7, 0xe3, 0x6f, 0x20, 0x96, 0x20, 0x80]);
});

test("Windows-1252 rejeita caracteres sem representação em vez de corromper o arquivo", () => {
  assert.throws(() => encodeWindows1252("Conta 😀"), /U\+1F600/);
});
