import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildTitleCandidates } from "../lib/reconciliation-candidates";
import { suggestBankTitleMatches } from "../lib/bank-title-reconciliation";

/**
 * Decisão de JX (2026-12-29): guardar nome fantasia E razão social.
 * Exibição pela fantasia; casamento e busca pelos dois nomes.
 */
const record = (description: string) => ({
  id: "r1", date: "2026-11-10", description, amount: 100,
  direction: "saida", status: "pendente",
});
const title = {
  id: "t1", documentNumber: "12345", amount: 100,
  customerName: "Masion Tortas",
  customerLegalName: "Masion das Tortas Comercio de Alimentos Ltda",
  dueDate: "2026-11-12", status: "pendente", category: "payable",
};

test("mesa: extrato com razão social casa mesmo exibindo nome fantasia", () => {
  const map = buildTitleCandidates(
    [record("PIX MASION DAS TORTAS COMERCIO DE ALIMENTOS")] as any,
    [title] as any
  );
  assert.equal(map.get("r1")?.[0].confidence, "exato");
  assert.equal(map.get("r1")?.[0].title.customerName, "Masion Tortas");
});

test("mesa: extrato com nome fantasia continua casando", () => {
  const map = buildTitleCandidates(
    [record("PIX MASION TORTAS")] as any,
    [title] as any
  );
  assert.equal(map.get("r1")?.[0].confidence, "exato");
});

test("mesa: sem razão guardada, extrato só com razão não casa pela fantasia", () => {
  const semRazao = { ...title, customerLegalName: undefined, customerName: "Loja da Esquina" };
  const map = buildTitleCandidates(
    [record("PIX MASION DAS TORTAS COMERCIO DE ALIMENTOS")] as any,
    [semRazao] as any
  );
  assert.equal(map.size, 0);
});

test("motor banco↔título: similaridade usa o melhor sinal entre os dois nomes", () => {
  const financialTitle = {
    id: "t1", direction: "payable" as const, counterparty: "Masion Tortas",
    counterpartyLegalName: "Masion das Tortas Comercio de Alimentos Ltda",
    documentNumber: "12345", dueDate: "2026-11-12",
    amountMinor: 10000, remainingMinor: 10000,
  };
  const movement = (description: string) => ({
    id: "m1", transactionDate: "2026-11-12", description,
    amountMinor: 10000, direction: "saída" as const,
    sourceRecordId: "m1", availableMinor: 10000,
  });
  assert.equal(
    suggestBankTitleMatches([financialTitle], [movement("PIX MASION DAS TORTAS COMERCIO DE ALIMENTOS")])[0]?.status,
    "exact"
  );
  assert.equal(
    suggestBankTitleMatches([financialTitle], [movement("PIX MASION TORTAS")])[0]?.status,
    "exact"
  );
});

test("busca encontra pela razão social (mesa, vínculo manual e títulos)", () => {
  const useConciliacao = readFileSync(
    "app/components/finance/conciliacao/use-conciliacao.ts", "utf8");
  assert.ok(useConciliacao.includes("c.title.customerLegalName"));
  const tabUnmatched = readFileSync(
    "app/components/finance/conciliacao/tab-unmatched.tsx", "utf8");
  assert.ok(tabUnmatched.includes("title.customerLegalName"));
  const baixas = readFileSync("app/components/finance/baixas-view.tsx", "utf8");
  assert.ok(baixas.includes("t.customerLegalName"));
  const titlesRoute = readFileSync("app/api/titles/route.ts", "utf8");
  assert.ok(titlesRoute.includes("counterparty_legal_name"));
  assert.ok(titlesRoute.includes("customerLegalName: row.counterparty_legal_name"));
});

test("migration da razão social é idempotente nas duas tabelas", () => {
  const migration = readFileSync(
    "supabase/migrations/20270111000000_counterparty_legal_name.sql", "utf8");
  assert.ok(migration.includes("alter table public.payable_titles"));
  assert.ok(migration.includes("alter table public.receivable_titles"));
  assert.equal(
    migration.match(/add column if not exists counterparty_legal_name/g)?.length, 2);
});
