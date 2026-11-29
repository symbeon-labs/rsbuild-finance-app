import test from "node:test";
import assert from "node:assert/strict";
import { reconcileTitles, type ExistingTitle, type TitleCandidate } from "../lib/title-reconciliation";

const base: TitleCandidate = { direction: "receivable", documentNumber: "00042503", counterparty: "Duas Rodas Nordeste Ltda", dueDate: "2026-11-30", amountMinor: 32700 };
const existing: ExistingTitle[] = [{ ...base, id: "title-1", documentNumber: "42503", counterparty: "DUAS RODAS NORDESTE" }];

test("reconhece correspondência exata ignorando zeros à esquerda e sufixos societários", () => {
  const result = reconcileTitles([base], existing);
  assert.equal(result.results[0].status, "exact");
  assert.deepEqual(result.results[0].matchedTitleIds, ["title-1"]);
});
test("classifica divergência de valor sem tratar como novo", () => {
  const result = reconcileTitles([{ ...base, amountMinor: 25113 }], existing);
  assert.equal(result.results[0].status, "divergent");
  assert.deepEqual(result.results[0].differences, ["valor"]);
});
test("não usa N/D como documento e classifica fallback único como provável", () => {
  const input = { ...base, documentNumber: "N/D" };
  const result = reconcileTitles([input], existing);
  assert.equal(result.results[0].status, "probable");
});
test("marca múltiplos candidatos sem documento como ambíguos", () => {
  const input = { ...base, documentNumber: "N/D" };
  const result = reconcileTitles([input], [...existing, { ...existing[0], id: "title-2" }]);
  assert.equal(result.results[0].status, "ambiguous");
});
test("separa pagar e receber mesmo com os demais campos idênticos", () => {
  const input = { ...base, direction: "payable" as const };
  const result = reconcileTitles([input], existing);
  assert.equal(result.results[0].status, "new");
});
test("identifica repetição dentro do próprio lote", () => {
  const result = reconcileTitles([base, base], existing);
  assert.equal(result.results[1].status, "duplicate_in_file");
  assert.equal(result.summary.duplicate_in_file, 1);
});
test("sinaliza documento existente com contraparte divergente para revisão", () => {
  const result = reconcileTitles([{ ...base, counterparty: "Outra empresa" }], existing);
  assert.equal(result.results[0].status, "divergent");
  assert.deepEqual(result.results[0].differences, ["contraparte"]);
});
