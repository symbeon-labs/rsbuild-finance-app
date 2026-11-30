import test from "node:test";
import assert from "node:assert/strict";
import { buildBankMovementDistribution } from "../lib/executive-bank-distribution";

test("groups movements by persisted account ID, not bank name", () => {
  const result = buildBankMovementDistribution([
    { accountId: "safra-1", bankName: "Banco Safra", amount: 100 },
    { accountId: "safra-1", bankName: "Safra", amount: 50 },
    { accountId: "itau-1", bankName: "Itaú Unibanco", amount: 75 }
  ]);

  assert.equal(result.length, 2);
  assert.deepEqual(
    result.map(({ accountId, count, total }) => ({ accountId, count, total })),
    [
      { accountId: "safra-1", count: 2, total: 150 },
      { accountId: "itau-1", count: 1, total: 75 }
    ]
  );
});

test("does not infer an account from bankName when accountId is missing", () => {
  const result = buildBankMovementDistribution([
    { bankName: "Banco Safra", amount: 100 },
    { bankName: "Itaú Unibanco", amount: 50 },
    { amount: 25 },
    { accountId: "  ", bankName: "Banco Safra", amount: 10 }
  ]);

  assert.equal(result.length, 1);
  assert.equal(result[0].accountId, null);
  assert.equal(result[0].bank, "Conta não identificada");
  assert.equal(result[0].count, 4);
  assert.equal(result[0].total, 185);
});

test("uses bankName only as a display label for a persisted account", () => {
  const result = buildBankMovementDistribution([
    { accountId: "account-1", bankName: "  Banco Safra  ", amount: 20 },
    { accountId: "account-2", amount: 30 }
  ]);

  assert.equal(result.find((item) => item.accountId === "account-1")?.bank, "Banco Safra");
  assert.equal(result.find((item) => item.accountId === "account-2")?.bank, "Conta cadastrada");
});

test("preserves signed amount semantics and counts outgoing movements", () => {
  const result = buildBankMovementDistribution([
    { accountId: "account-1", bankName: "Banco", amount: 100 },
    { accountId: "account-1", bankName: "Banco", amount: -35 }
  ]);

  assert.equal(result[0].count, 2);
  assert.equal(result[0].total, 65);
});

test("returns an empty distribution when no movements are loaded", () => {
  assert.deepEqual(buildBankMovementDistribution([]), []);
});
