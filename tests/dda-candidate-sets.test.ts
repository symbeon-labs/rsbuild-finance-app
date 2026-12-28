import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { findDdaCandidateSets, isDdaAggregateMovement } from "../lib/dda-candidate-sets";
import type { ReceivableTitle } from "../lib/reconciliation";

const record = {
  amount: -140550,
  date: "2026-11-23",
  direction: "saída",
  description: "PAGAMENTO DE BOLETO DDA"
};

const title = (id: string, amount: number, extra: Partial<ReceivableTitle> = {}): ReceivableTitle => ({
  id,
  documentNumber: `DOC-${id}`,
  customerName: `Fornecedor ${id}`,
  amount,
  balance: amount,
  dueDate: "2026-11-23",
  category: "payable",
  status: "pendente",
  ...extra
});

test("reconhece boleto DDA como agregado", () => {
  assert.equal(isDdaAggregateMovement("PAGAMENTO DE BOLETO DDA"), true);
  assert.equal(isDdaAggregateMovement("PIX ENVIADO FORNECEDOR"), false);
});

test("monta conjunto exato N:1 que fecha o DDA ao centavo", () => {
  const result = findDdaCandidateSets(record, [
    title("a", 100000),
    title("b", 30000),
    title("c", 10550),
    title("fora-da-janela", 140550, { dueDate: "2026-09-01" }),
    title("receber", 140550, { category: "receivable" })
  ]);
  assert.equal(result.sets.length, 1);
  assert.deepEqual(result.sets[0].titles.map((t) => t.id).sort(), ["a", "b", "c"]);
  assert.equal(result.sets[0].differenceMinor, 0);
  assert.equal(result.sets[0].openCount, 3);
  assert.equal(result.sets[0].confirmableAsConference, false);
});

test("conjunto só de liquidados confirma como conferência; misto não", () => {
  const settled = (id: string, amount: number) =>
    title(id, amount, { status: "baixado", balance: 0, paidAmount: amount, settlementDate: "2026-11-23" });
  const result = findDdaCandidateSets(record, [
    settled("a", 100000),
    settled("b", 40550),
    title("c", 40550)
  ]);
  const conference = result.sets.find((set) => set.confirmableAsConference);
  assert.ok(conference);
  assert.equal(conference.settledCount, 2);
  assert.equal(conference.openCount, 0);
  // Ranking: conferível vem primeiro.
  assert.equal(result.sets[0].confirmableAsConference, true);
  assert.ok(result.sets.some((set) => !set.confirmableAsConference && set.openCount === 1));
});

test("sem fechamento exato, nenhum conjunto é inventado", () => {
  const result = findDdaCandidateSets(record, [title("a", 100000), title("b", 30000)]);
  assert.deepEqual(result.sets, []);
  assert.equal(result.poolSize, 2);
});

test("tetos limitam pool e tamanho do conjunto", () => {
  const many = Array.from({ length: 80 }, (_, i) => title(`t${i}`, 1000 + i));
  const capped = findDdaCandidateSets(record, many, { maxPool: 10 });
  assert.equal(capped.poolSize, 10);
  assert.equal(capped.truncated, true);

  const nine = Array.from({ length: 9 }, (_, i) => title(`n${i}`, 140550 / 9));
  const tooBig = findDdaCandidateSets(record, nine, { maxSetSize: 8 });
  assert.deepEqual(tooBig.sets, []);
});

test("UI: conjuntos são o caminho principal e busca manual é último recurso", () => {
  const ui = readFileSync("app/components/finance/conciliacao/tab-unmatched.tsx", "utf8");
  assert.match(ui, /Conjuntos candidatos que fecham/);
  assert.match(ui, /Ver conjuntos candidatos/);
  assert.match(ui, /trilha de agregado DDA/);
  assert.match(ui, /arquivo DDA\/CNAB/);
  assert.match(ui, /Busca manual de título \(último recurso\)/);
  assert.match(ui, /Confirmar conferência do conjunto/);
  const hook = readFileSync("app/components/finance/conciliacao/use-conciliacao.ts", "utf8");
  assert.match(hook, /handleConfirmDdaCandidateSet/);
  assert.match(hook, /sem nova baixa/);
});
