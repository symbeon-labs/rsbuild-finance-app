import assert from "node:assert/strict";
import test from "node:test";
import { buildBankDistribution } from "../lib/financial-account-aliases";

const account = (
  id: string,
  name: string,
  institution: string | null,
  bank_code?: string | null,
  external_reference?: string | null
) => ({ id, name, institution, bank_code, external_reference });

const item = (distribution: ReturnType<typeof buildBankDistribution>, label: string) =>
  distribution.find((entry) => entry.bank === label);

test("does not assign a shared institution alias to either wallet", () => {
  const result = buildBankDistribution(
    [{ bankAccount: "Itaú", amount: 100 }],
    [account("1", "Conta operacional", "Itaú"), account("2", "Recebimentos", "Itaú")]
  );
  assert.equal(item(result, "Conta não identificada")?.total, 100);
  assert.equal(item(result, "Itaú")?.count, 0);
});

test("does not assign a duplicated bank code", () => {
  const result = buildBankDistribution(
    [{ bankAccount: "341", amount: 75 }],
    [account("1", "Conta A", "Itaú", "341"), account("2", "Conta B", "Itaú", "341")]
  );
  assert.equal(item(result, "Conta não identificada")?.total, 75);
});

test("assigns a unique account name", () => {
  const result = buildBankDistribution(
    [{ bankAccount: "Conta operacional", amount: 120 }],
    [account("1", "Conta operacional", "Itaú"), account("2", "Conta recebimentos", "Itaú")]
  );
  assert.equal(item(result, "Itaú")?.count, 1);
  assert.equal(item(result, "Itaú")?.total, 120);
});

test("assigns a unique external reference", () => {
  const result = buildBankDistribution(
    [{ bankAccount: "EXT-001", amount: 200 }],
    [account("1", "Conta A", "Itaú", "341", "EXT-001")]
  );
  assert.equal(item(result, "Itaú")?.total, 200);
});

test("does not assign a duplicated external reference", () => {
  const result = buildBankDistribution(
    [{ bankAccount: "EXT-001", amount: 200 }],
    [account("1", "Conta A", "Itaú", undefined, "EXT-001"), account("2", "Conta B", "Itaú", undefined, "EXT-001")]
  );
  assert.equal(item(result, "Conta não identificada")?.total, 200);
});

test("does not assign monetary values as bank aliases", () => {
  const result = buildBankDistribution(
    [{ bankAccount: "10289.97", amount: 89.97 }, { bankAccount: "1.396,19", amount: 10 }],
    [account("1", "10289.97", "Banco Exemplo"), account("2", "139619", "Outro Banco")]
  );
  assert.equal(item(result, "Banco Exemplo")?.count, 0);
  assert.equal(item(result, "Conta não identificada")?.count, 2);
});

test("normalizes accents without creating false account matches", () => {
  const result = buildBankDistribution(
    [{ bankAccount: "conta operacional", amount: 50 }],
    [account("1", "Conta Operaciónal", "Banco Exemplo")]
  );
  assert.equal(item(result, "Banco Exemplo")?.total, 50);
});

test("keeps active accounts visible with zero totals", () => {
  const result = buildBankDistribution(
    [],
    [account("1", "Conta A", "Itaú"), account("2", "Conta B", "Safra")]
  );
  assert.equal(result.length, 2);
  assert.equal(result.every((entry) => entry.total === 0), true);
});
