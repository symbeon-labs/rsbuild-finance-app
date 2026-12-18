import test from "node:test";
import assert from "node:assert/strict";
import { runUroShadow, type UroEngineObservation } from "../lib/unified-reconciliation-orchestrator";

const observation = (overrides: Partial<UroEngineObservation> = {}): UroEngineObservation => ({
  engine: "bidirectional",
  organizationId: "org-a",
  subjectId: "title-1",
  counterpartIds: ["movement-1"],
  outcome: "MATCH",
  direction: "saída",
  amountMinor: 125000,
  evidence: [{ code: "EXACT_AMOUNT", description: "Valor exato" }],
  ...overrides
});

test("URO shadow: two engines agreeing on the same pair produce AGREEMENT", () => {
  const result = runUroShadow({
    runId: "run-1",
    organizationId: "org-a",
    observations: [
      observation(),
      observation({ engine: "bank_title" })
    ]
  });
  assert.equal(result.mode, "SHADOW");
  assert.equal(result.decisions[0].status, "AGREEMENT");
  assert.equal(result.decisions[0].settlementAuthorized, false);
});

test("URO shadow: a single engine match is only PARTIAL_AGREEMENT", () => {
  const result = runUroShadow({
    runId: "run-2",
    organizationId: "org-a",
    observations: [observation()]
  });
  assert.equal(result.decisions[0].status, "PARTIAL_AGREEMENT");
});

test("URO shadow: conflicting amount or direction is CONFLICT", () => {
  const result = runUroShadow({
    runId: "run-3",
    organizationId: "org-a",
    observations: [
      observation(),
      observation({ engine: "bank_title", amountMinor: 125001 })
    ]
  });
  assert.equal(result.decisions[0].status, "CONFLICT");
});

test("URO shadow: review evidence prevents agreement", () => {
  const result = runUroShadow({
    runId: "run-4",
    organizationId: "org-a",
    observations: [
      observation(),
      observation({ engine: "bank_title", outcome: "REVIEW", counterpartIds: [] })
    ]
  });
  assert.equal(result.decisions[0].status, "AMBIGUOUS");
});

test("URO shadow: cross-tenant observations are rejected", () => {
  const result = runUroShadow({
    runId: "run-5",
    organizationId: "org-a",
    observations: [observation({ organizationId: "org-b" })]
  });
  assert.equal(result.decisions[0].status, "REJECTED");
  assert.equal(result.metrics.rejected, 1);
});

test("URO shadow: malformed match without counterpart is rejected", () => {
  const result = runUroShadow({
    runId: "run-6",
    organizationId: "org-a",
    observations: [observation({ counterpartIds: [] })]
  });
  assert.equal(result.decisions[0].status, "REJECTED");
});

test("URO shadow: duplicate engine observations do not count as independent agreement", () => {
  const result = runUroShadow({
    runId: "run-7",
    organizationId: "org-a",
    observations: [observation(), observation()]
  });
  assert.equal(result.decisions[0].status, "PARTIAL_AGREEMENT");
  assert.equal(result.decisions[0].supportingEngines.length, 1);
});

test("URO shadow: competing counterparties for one subject produce CONFLICT", () => {
  const result = runUroShadow({
    runId: "run-8",
    organizationId: "org-a",
    observations: [
      observation(),
      observation({ engine: "bank_title", counterpartIds: ["movement-2"] })
    ]
  });
  assert.equal(result.decisions.length, 1);
  assert.equal(result.decisions[0].status, "CONFLICT");
  assert.deepEqual(result.decisions[0].counterpartIds.sort(), ["movement-1", "movement-2"]);
});

test("URO shadow: matching observations without evidence remain INSUFFICIENT_EVIDENCE", () => {
  const result = runUroShadow({
    runId: "run-9",
    organizationId: "org-a",
    observations: [
      observation({ evidence: [] }),
      observation({ engine: "bank_title", evidence: [] })
    ]
  });
  assert.equal(result.decisions[0].status, "INSUFFICIENT_EVIDENCE");
});

test("URO shadow: invalid runtime direction is rejected", () => {
  const result = runUroShadow({
    runId: "run-10",
    organizationId: "org-a",
    observations: [observation({ direction: "sideways" as "entrada" })]
  });
  assert.equal(result.decisions[0].status, "REJECTED");
});

test("URO shadow: grouped movements are preserved as one candidate set", () => {
  const result = runUroShadow({
    runId: "run-11",
    organizationId: "org-a",
    observations: [
      observation({ counterpartIds: ["movement-1", "movement-2"] }),
      observation({ engine: "bank_title", counterpartIds: ["movement-1", "movement-2"] })
    ]
  });
  assert.equal(result.decisions[0].status, "AGREEMENT");
  assert.deepEqual(result.decisions[0].counterpartIds, ["movement-1", "movement-2"]);
});
