import assert from "node:assert/strict";
import test from "node:test";
import { buildBatchMatchPlan, runBatchMatchPlan, batchMatchSummary } from "../lib/batch-match-plan";
import type { FinancialRecord } from "../lib/finance";
import type { ReceivableTitle } from "../lib/reconciliation";

const record = (id: string, amount: number, description = "PIX RECEBIDO CLIENTE"): FinancialRecord => ({
  id, date: "2026-12-10", description, amount,
  direction: amount >= 0 ? "entrada" : "saída",
  category: "receita", source: "Safra", status: "pendente"
});
const title = (id: string, amount: number, status: ReceivableTitle["status"]): ReceivableTitle => ({
  id, documentNumber: `DOC-${id}`, customerName: `Cliente ${id}`, amount,
  dueDate: "2026-12-10", status, balance: status === "baixado" ? 0 : amount,
  paidAmount: status === "baixado" ? amount : undefined
});
const cand = (t: ReceivableTitle, confidence = "exato", diff = 0) => ({ title: t, confidence, amountDifference: diff });

test("lote separa conferir, baixar e sugestão sem misturar", () => {
  const records = [record("a", 100), record("b", 200), record("c", 290)];
  const map = new Map([
    ["a", [cand(title("ta", 100, "baixado"))]],
    ["b", [cand(title("tb", 200, "pendente"))]],
    ["c", [cand(title("tc", 300, "pendente"), "aproximado", -10)]]
  ]);
  assert.deepEqual(buildBatchMatchPlan("conferir", records, map).items.map((i) => i.record.id), ["a"]);
  assert.deepEqual(buildBatchMatchPlan("baixar", records, map).items.map((i) => i.record.id), ["b"]);
  const sugestao = buildBatchMatchPlan("sugestao", records, map);
  assert.deepEqual(sugestao.items.map((i) => i.record.id), ["c"]);
  assert.equal(sugestao.totalAmount, 290);
});

test("ambíguo e título repetido viram exceção nomeada, não entram no lote", () => {
  const records = [record("a", 100), record("b", 100), record("c", 100)];
  const shared = title("t", 100, "baixado");
  const map = new Map([
    ["a", [cand(shared)]],
    ["b", [cand(shared)]],
    ["c", [cand(title("t2", 100, "baixado")), cand(title("t3", 100, "baixado"))]]
  ]);
  const plan = buildBatchMatchPlan("conferir", records, map);
  assert.deepEqual(plan.items.map((i) => i.record.id), ["a"]);
  assert.equal(plan.exceptions.length, 2);
});

test("agregado nunca entra no lote", () => {
  const records = [record("a", -0.15, "TAR PIX QR CODE SAFRAPAY")];
  const map = new Map([["a", [cand(title("t", 0.15, "pendente"))]]]);
  assert.equal(buildBatchMatchPlan("baixar", records, map).items.length, 0);
});

test("um erro não trava o lote inteiro", async () => {
  const records = [record("a", 100), record("b", 200), record("c", 300)];
  const map = new Map(records.map((r) => [r.id, [cand(title(`t${r.id}`, Math.abs(r.amount), "baixado"))]]));
  const plan = buildBatchMatchPlan("conferir", records, map);
  const results = await runBatchMatchPlan(plan, async (item) => {
    if (item.record.id === "b") throw new Error("decisão recusada");
  });
  assert.deepEqual(results.map((r) => r.ok), [true, false, true]);
  assert.match(batchMatchSummary(plan, results), /2 de 3 conferência/);
  assert.match(batchMatchSummary(plan, results), /sem nova baixa/);
});

import { batchPreparerGroups, batchPreparerSummary, buildBatchPreparer, runBatchMatchPlanChunked, runBatchPreparer } from "../lib/batch-match-plan";

test("preparador: aprovação humana conta toda decisão aguardando confirmação", () => {
  const records = [
    record("conf", 100), record("baixa", 200), record("agg", -0.15, "TAR PIX QR CODE SAFRAPAY"),
    record("parcial", 290), record("sem", 50), record("amb", 80), record("dup", 100)
  ];
  const shared = title("tconf", 100, "baixado");
  const map = new Map([
    ["conf", [cand(shared)]],
    ["baixa", [cand(title("tbaixa", 200, "pendente"))]],
    ["parcial", [cand(title("tp", 300, "pendente"), "aproximado", -10)]],
    ["amb", [cand(title("ta1", 80, "pendente")), cand(title("ta2", 80, "pendente"))]],
    ["dup", [cand(shared)]]
  ]);
  const p = buildBatchPreparer(records, map);
  assert.deepEqual(p.conferir.items.map((i) => i.record.id), ["conf"]);
  assert.deepEqual(p.baixar.items.map((i) => i.record.id), ["baixa"]);
  assert.deepEqual(p.agregados.map((r) => r.id), ["agg"]);
  assert.deepEqual(p.revisao.map((i) => i.record.id), ["parcial", "sem", "amb", "dup"]);
  assert.match(p.revisao.find((i) => i.record.id === "dup")!.reason, /duplicado/);
  const groups = batchPreparerGroups(p);
  assert.deepEqual(groups.map((g) => [g.id, g.count]), [["prontos", 3], ["revisao", 4]]);
  assert.equal(groups[0].label, "Prontos · aguardando confirmação");
});

test("uma confirmação executa operações simultâneas; revisão não executa", async () => {
  const records = [record("conf", 100), record("baixa", 200), record("agg", -0.15, "TAR PIX QR CODE SAFRAPAY"), record("parcial", 290)];
  const map = new Map([
    ["conf", [cand(title("tc", 100, "baixado"))]],
    ["baixa", [cand(title("tb", 200, "pendente"))]],
    ["parcial", [cand(title("tp", 300, "pendente"), "aproximado", -10)]]
  ]);
  const p = buildBatchPreparer(records, map);
  const calls: string[] = [];
  const results = await runBatchPreparer(p, {
    conferir: async (plan) => plan.items.map((i) => { calls.push(`conferir:${i.record.id}`); return { recordId: i.record.id, titleId: i.title.id, ok: true }; }),
    baixar: async (items) => items.map((i) => { calls.push(`baixar:${i.record.id}`); return { recordId: i.record.id, titleId: i.title.id, ok: true }; }),
    reconhecerAgregados: async (rs) => { calls.push(`agregado:${rs.map((r) => r.id).join(",")}`); return { okIds: rs.map((r) => r.id), errors: [] }; }
  });
  assert.deepEqual(calls, ["conferir:conf", "agregado:agg", "baixar:baixa"]);
  assert.match(batchPreparerSummary(p, results), /1 em revisão humana, fora do lote/);
});

test("blocos: uma chamada por bloco, progresso e fallback isola o item já decidido", async () => {
  const records = [record("a", 100), record("b", 100), record("c", 100), record("d", 100)];
  const map = new Map(records.map((r) => [r.id, [cand(title(`t-${r.id}`, 100, "baixado"))]]));
  const plan = buildBatchMatchPlan("conferir", records, map);
  const chunkCalls: number[] = []; const progress: string[] = [];
  const ok = await runBatchMatchPlanChunked(plan,
    async (items) => { chunkCalls.push(items.length); },
    async () => { throw new Error("não deveria cair para item a item"); },
    (done, total) => progress.push(`${done}/${total}`), 3);
  assert.deepEqual(chunkCalls, [3, 1]);
  assert.deepEqual(progress, ["3/4", "4/4"]);
  assert.equal(ok.filter((r) => r.ok).length, 4);

  // Retomada: bloco com item já decidido falha inteiro; fallback grava os
  // demais e o duplicado vira erro isolado, sem duplicar o resto.
  const resumed = await runBatchMatchPlanChunked(plan,
    async () => { throw new Error("already has an active association"); },
    async (item) => { if (item.record.id === "b") throw new Error("already has an active association"); },
    undefined, 100);
  assert.deepEqual(resumed.map((r) => r.ok), [true, false, true, true]);
});
