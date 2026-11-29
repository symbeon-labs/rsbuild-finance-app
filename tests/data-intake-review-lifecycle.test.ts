import test from "node:test";
import assert from "node:assert/strict";

type Status = "received" | "under_review" | "accepted" | "rejected";

function canTransition(from: Status, to: Status): boolean {
  return (from === "received" && to === "under_review")
    || (from === "under_review" && (to === "accepted" || to === "rejected"));
}

test("allows only the documented Data Intake review transitions", () => {
  assert.equal(canTransition("received", "under_review"), true);
  assert.equal(canTransition("under_review", "accepted"), true);
  assert.equal(canTransition("under_review", "rejected"), true);
});

test("rejects skipped, reversed and terminal-state transitions", () => {
  const statuses: Status[] = ["received", "under_review", "accepted", "rejected"];
  for (const from of statuses) {
    for (const to of statuses) {
      const expected = (from === "received" && to === "under_review")
        || (from === "under_review" && (to === "accepted" || to === "rejected"));
      assert.equal(canTransition(from, to), expected, `${from} -> ${to}`);
    }
  }
});
