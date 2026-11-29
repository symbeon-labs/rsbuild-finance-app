import test from "node:test";
import assert from "node:assert/strict";
import { suggestBankTitleMatches, type FinancialTitle, type BankMovement } from "../lib/bank-title-reconciliation";

const title: FinancialTitle = {
  id: "payable-1", direction: "payable", counterparty: "Bella Produtos Alimenticios",
  documentNumber: "NF-100", dueDate: "2026-11-12", amountMinor: 10000, remainingMinor: 10000
};
const movement = (id: string, amountMinor: number, description = "PIX BELLA PRODUTOS ALIMENTICIOS", date = "2026-11-12"): BankMovement => ({
  id, transactionDate: date, description, amountMinor, direction: "saída", sourceRecordId: id, availableMinor: amountMinor
});

test("suggests exact single movement without auto-settlement", () => {
  const result = suggestBankTitleMatches([title], [movement("m1", 10000)]);
  assert.equal(result[0].status, "exact");
  assert.equal(result[0].matchedMinor, 10000);
});
test("suggests partial movement and preserves remaining balance", () => {
  const result = suggestBankTitleMatches([title], [movement("m1", 4000)]);
  assert.equal(result[0].status, "partial");
  assert.equal(result[0].remainingAfterMinor, 6000);
});
test("groups two movements when their sum equals the title balance", () => {
  const result = suggestBankTitleMatches([title], [movement("m1", 4000), movement("m2", 6000)]);
  assert.equal(result[0].status, "grouped");
  assert.deepEqual(result[0].movementIds, ["m1", "m2"]);
});
test("does not reuse a movement across two exact title suggestions", () => {
  const second = { ...title, id: "payable-2" };
  const result = suggestBankTitleMatches([title, second], [movement("m1", 10000)]);
  assert.equal(result.filter(item => item.movementIds.includes("m1")).length, 1);
});
test("does not cross-match inbound movements against payables", () => {
  const inbound = { ...movement("m1", 10000), direction: "entrada" as const };
  assert.deepEqual(suggestBankTitleMatches([title], [inbound]), []);
});
test("rejects weak counterparty matches", () => {
  assert.deepEqual(suggestBankTitleMatches([title], [movement("m1", 10000, "TARIFA BANCARIA")]), []);
});
