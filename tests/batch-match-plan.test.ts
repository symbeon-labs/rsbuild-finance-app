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
