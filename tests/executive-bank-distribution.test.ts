import test from "node:test";
import assert from "node:assert/strict";
import { buildBankMovementDistribution, summarizeBankMovementsByAccount } from "../lib/executive-bank-distribution";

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

test("entradas, saídas e saldo por conta; total é o volume", () => {
  const result = buildBankMovementDistribution([
    { accountId: "account-1", bankName: "Banco", amount: 100, direction: "entrada" },
    { accountId: "account-1", bankName: "Banco", amount: 35, direction: "saída" },
    { accountId: "account-1", bankName: "Banco", amount: -5 }
  ]);

  assert.equal(result[0].count, 3);
  assert.equal(result[0].incoming, 100);
  assert.equal(result[0].outgoing, 40);
  assert.equal(result[0].balance, 60);
  assert.equal(result[0].total, 140);
});

test("contas do mesmo banco são identificadas pela conta, nunca só pelo banco", () => {
  const summary = summarizeBankMovementsByAccount([
    { accountId: "safra-als", bankName: "Banco Safra", accountLabel: "Banco Safra · conta 00085887641", amount: 100, direction: "entrada", date: "2026-11-03" },
    { accountId: "safra-csn", bankName: "Banco Safra", accountLabel: "Banco Safra · conta 00085887650", amount: 50, direction: "saída", date: "2026-11-30" },
    { accountId: "safra-pl", bankName: "Banco Safra", branchId: "00800", amount: 10, direction: "entrada", date: "2026-11-10" }
  ]);

  assert.deepEqual(
    summary.items.map((item) => item.label).sort(),
    ["Banco Safra · ag. 00800", "Banco Safra · conta 00085887641", "Banco Safra · conta 00085887650"]
  );
  // Total do bloco fecha com a soma das contas.
  assert.equal(summary.count, 3);
  assert.equal(summary.incoming, 110);
  assert.equal(summary.outgoing, 50);
  assert.equal(summary.balance, 60);
  assert.equal(summary.total, summary.items.reduce((sum, item) => sum + item.total, 0));
  assert.equal(summary.periodStart, "2026-11-03");
  assert.equal(summary.periodEnd, "2026-11-30");
});

test("returns an empty distribution when no movements are loaded", () => {
  assert.deepEqual(buildBankMovementDistribution([]), []);
});
