import test from "node:test";
import assert from "node:assert/strict";
import { adaptBidirectionalResults, adaptBankTitleSuggestions, adaptBankOmieResults } from "../lib/uro-adapters";
import type { FinancialMatchResult } from "../lib/reconciliation-engine";
import type { FinancialRecord, MatchResult } from "../lib/finance";
import type { BankMovement, BankTitleSuggestion } from "../lib/bank-title-reconciliation";

const bankRecord: FinancialRecord = {
  id: "bank-1", date: "2026-11-17", description: "PIX FORNECEDOR ALFA",
  amount: 1250, direction: "saída", category: "Fornecedor", source: "OFX", status: "pendente"
};
const movement: BankMovement = {
  id: "movement-1", transactionDate: "2026-11-17", description: "PIX FORNECEDOR ALFA",
  amountMinor: 125000, direction: "saída", sourceRecordId: "bank-1", availableMinor: 125000
};

test("URO adapter A maps a bidirectional match without mutating source records", () => {
  const source: FinancialMatchResult = {
    title: { id: "title-1", counterpartyName: "Fornecedor Alfa", amount: 1250, dueDate: "2026-11-17", direction: "saída", status: "pendente" },
    record: bankRecord, status: "matched", confidence: "high", amountDifference: 0,
    candidates: [{ titleId: "title-1", recordId: "bank-1", score: 100, amountDifference: 0, evidence: ["exact_amount"] }],
    reasons: ["Unique candidate"]
  };
  const adapted = adaptBidirectionalResults("org-a", [source]);
  assert.equal(adapted[0].outcome, "MATCH");
  assert.deepEqual(adapted[0].counterpartIds, ["bank-1"]);
  assert.equal(bankRecord.status, "pendente");
});

test("URO adapter B preserves grouped bank movement IDs", () => {
  const suggestion: BankTitleSuggestion = {
    titleId: "title-1", direction: "payable", status: "grouped", confidence: 0.9,
    movementIds: ["movement-1", "movement-2"], matchedMinor: 125000, remainingAfterMinor: 0,
    reasons: ["Grouped exact amount"]
  };
  const adapted = adaptBankTitleSuggestions("org-a", [suggestion], [
    movement, { ...movement, id: "movement-2", amountMinor: 50000, availableMinor: 50000 }
  ]);
  assert.equal(adapted[0].outcome, "MATCH");
  assert.deepEqual(adapted[0].counterpartIds, ["movement-1", "movement-2"]);
});

test("URO adapter B quarantines suggestions whose movement references are missing", () => {
  const suggestion: BankTitleSuggestion = {
    titleId: "title-1", direction: "payable", status: "grouped", confidence: 0.9,
    movementIds: ["movement-missing"], matchedMinor: 125000, remainingAfterMinor: 0,
    reasons: ["Grouped exact amount"]
  };
  const adapted = adaptBankTitleSuggestions("org-a", [suggestion], []);
  assert.equal(adapted[0].outcome, "CONFLICT");
  assert.deepEqual(adapted[0].counterpartIds, []);
});

test("URO adapter C requires explicit canonical subject resolution", () => {
  const matched: MatchResult = {
    bankRecord, omieRecord: { id: "omie-1", date: "2026-11-17", description: "Fornecedor Alfa", amount: 1250, direction: "saída" },
    matchType: "automatic", matchScore: 100, matchReason: "exact amount and date"
  };
  const adapted = adaptBankOmieResults("org-a", {
    matched: [matched], unmatchedBank: [], unmatchedOmie: []
  }, bank => "canonical-title-for-" + (bank?.id ?? "missing-bank"));
  assert.equal(adapted[0].subjectId, "canonical-title-for-bank-1");
  assert.equal(adapted[0].outcome, "MATCH");
  assert.deepEqual(adapted[0].counterpartIds, ["omie-1"]);
});

test("URO adapter C preserves unmatched Omie-side records", () => {
  const omie = { id: "omie-only", date: "2026-11-18", description: "Fornecedor Beta", amount: 900, direction: "entrada" as const };
  const adapted = adaptBankOmieResults("org-a", {
    matched: [], unmatchedBank: [], unmatchedOmie: [omie]
  }, (_bank, record) => "canonical-title-for-" + record?.id);
  assert.equal(adapted[0].subjectId, "canonical-title-for-omie-only");
  assert.equal(adapted[0].outcome, "NO_MATCH");
});
