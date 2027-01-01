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

test("régua única com o RPC: DDA fora do padrão agregado não oferece conjunto", () => {
  // O banco (is_aggregate_bank_description + palavra DDA) recusa estas
  // descrições; a tela/rota não pode oferecer o que a confirmação nega.
  assert.equal(isDdaAggregateMovement("PAGAMENTO DDA TESTE QA72"), false);
  assert.equal(isDdaAggregateMovement("DEBITO DDA FORNECEDOR"), false);
  assert.equal(isDdaAggregateMovement("BOLETOS RECEBIDOS"), false);
  assert.equal(isDdaAggregateMovement("BOLETOS RECEBIDOS DDA"), true);
  assert.equal(isDdaAggregateMovement("pagamento de boleto dda"), true);
  // Paridade com o RPC (agregado + DDA): naturezas agregadas com DDA entram.
  assert.equal(isDdaAggregateMovement("SISPAG DDA"), true);
  assert.equal(isDdaAggregateMovement("TARIFA DDA"), true);
  assert.equal(isDdaAggregateMovement("FOLHA DDA"), true);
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
  assert.equal(result.sets[0].confirmableAsSetAllocation, true);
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
  assert.equal(conference.confirmableAsSetAllocation, false);
  assert.ok(result.sets.some((set) => set.confirmableAsSetAllocation && set.settledCount === 1));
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

test("alocação N:1: rota, RPC transacional e retorno só com baixa executada", () => {
  const route = readFileSync("app/api/reconciliation/dda-set/confirm/route.ts", "utf8");
  assert.match(route, /confirm_dda_set_allocation/);
  assert.match(route, /resolveActors/);
  assert.match(route, /actorName/);
  const migration = readFileSync(
    "supabase/migrations/20270119000000_dda_conjunto_alocacao_n1.sql", "utf8");
  assert.match(migration, /dda_set_amount_mismatch/);
  assert.match(migration, /dda_set_all_settled_use_conference/);
  assert.match(migration, /title_already_conferenced/);
  assert.match(migration, /idempotency_key_conflict/);
  assert.match(migration, /evidence_title_ids/);
  assert.match(migration, /actorName/);
  // Retorno Omie lê alocações executadas e ignora a decisão do conjunto
  // (movimento já tem baixa): liquidado conferido nunca vira linha.
  const retorno = readFileSync("app/api/omie/return-spreadsheet/route.ts", "utf8");
  assert.match(retorno, /settledRecordIds/);
  assert.match(retorno, /decisionKey: `allocation:\$\{allocation\.id\}`/);
  const pgtap = readFileSync("supabase/tests/dda_conjunto_alocacao_n1.test.sql", "utf8");
  assert.match(pgtap, /plan\(21\)/);
  assert.match(pgtap, /rollback;/);
});

test("UI: conjuntos são o caminho principal e busca manual é último recurso", () => {
  const ui = readFileSync("app/components/finance/conciliacao/tab-unmatched.tsx", "utf8");
  assert.match(ui, /Conjuntos candidatos que fecham/);
  assert.match(ui, /Ver conjuntos candidatos/);
  assert.match(ui, /trilha de agregado DDA/);
  assert.match(ui, /arquivo DDA\/CNAB/);
  assert.match(ui, /Busca manual de título \(último recurso\)/);
  assert.match(ui, /Confirmar conferência do conjunto/);
  assert.match(ui, /Baixar conjunto:/);
  assert.doesNotMatch(ui, /Conjunto com título aberto não baixa aqui/);
  const hook = readFileSync("app/components/finance/conciliacao/use-conciliacao.ts", "utf8");
  assert.match(hook, /handleConfirmDdaCandidateSet/);
  assert.match(hook, /sem nova baixa/);
  assert.match(hook, /dda-set\/confirm/);
  assert.match(hook, /idempotencyKey: `dda-set:/);
});
