import assert from "node:assert/strict";
import test from "node:test";
import { resolveManualSettlementTarget } from "../lib/manual-settlement-target";

const payable = "a0f00000-0000-4000-8000-000000000001";
const receivable = "a0f00000-0000-4000-8000-000000000002";

test("uses payable id when direction is payable", () => {
  assert.deepEqual(resolveManualSettlementTarget({ direction: "payable", payableTitleId: payable }), { direction: "payable", titleId: payable });
});

test("rejects empty payable id instead of inferring payable direction", () => {
  assert.equal(resolveManualSettlementTarget({ payableTitleId: "", receivableTitleId: receivable }), null === resolveManualSettlementTarget({ payableTitleId: "", receivableTitleId: receivable }) ? null : "unexpected");
  assert.deepEqual(resolveManualSettlementTarget({ payableTitleId: "", receivableTitleId: receivable }), { direction: "receivable", titleId: receivable });
});

test("rejects a payable direction paired with a receivable id", () => {
  assert.equal(resolveManualSettlementTarget({ direction: "payable", receivableTitleId: receivable }), null);
});

test("rejects conflicting generic and directional title ids", () => {
  assert.equal(resolveManualSettlementTarget({ direction: "payable", titleId: receivable, payableTitleId: payable }), null);
});

test("accepts legacy generic title id as receivable", () => {
  assert.deepEqual(resolveManualSettlementTarget({ titleId: receivable }), { direction: "receivable", titleId: receivable });
});

test("rejects malformed identifiers and unknown directions", () => {
  assert.equal(resolveManualSettlementTarget({ direction: "transfer", titleId: receivable }), null);
  assert.equal(resolveManualSettlementTarget({ titleId: "not-a-uuid" }), null);
});
