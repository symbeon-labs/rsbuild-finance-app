import assert from "node:assert/strict";
import test from "node:test";
import { batchQueueProgress, visibleBatchUnmatchedIds } from "../lib/batch-reconciliation-selection";

test("deselecting the active batch movement restores all pending queue entries", () => {
  assert.deepEqual(
    visibleBatchUnmatchedIds(["a", "b", "c"], null, ["a", "b", "c", "outside"]),
    ["a", "b", "c"]
  );
});

test("active selection narrows the main list to the selected queue movement", () => {
  assert.deepEqual(
    visibleBatchUnmatchedIds(["a", "b", "c"], "b", ["a", "b", "c"]),
    ["b"]
  );
});

test("batch progress counts the complete pending queue, not only the active row", () => {
  assert.deepEqual(
    batchQueueProgress(["a", "b", "c"], ["a", "b"], ["b"]),
    { pendingCount: 2, suggestedCount: 1 }
  );
});

test("completed or matched movements are excluded from pending queue progress", () => {
  assert.deepEqual(
    batchQueueProgress(["a", "b", "c"], ["b"], ["a", "b"]),
    { pendingCount: 1, suggestedCount: 1 }
  );
});
