import assert from "node:assert/strict";
import test from "node:test";
import { partitionAggregateBatch, type AggregateBatchRecord } from "../lib/aggregate-batch";
import { buildBatchPreparer, runBatchPreparer, batchPreparerSummary } from "../lib/batch-match-plan";
import type { FinancialRecord } from "../lib/finance";

const rec = (id: string, description: string, status = "pendente"): AggregateBatchRecord =>
  ({ id, description, status, category: null });

test("bloco de 500 com naturezas mistas entra por natureza, sem tudo-ou-nada", () => {
  // Volume real do lote QA 2026-12-24: 1.546 agregados misturados.
  const descriptions = [
    "TAR PIX QR CODE SAFRAPAY",
    "RESUMO VENDAS CARTAO CRED SAFRAPAY VISA",
    "SISPAG SALARIOS",
    "RENDIMENTOS REND PAGO APLIC AUT MAIS"
  ];
  const records = Array.from({ length: 1546 }, (_, i) => rec(`r${i}`, descriptions[i % 4]));
  const { byNature, failures } = partitionAggregateBatch(records, "acknowledge");
  assert.equal(failures.length, 0);
  assert.equal([...byNature.values()].reduce((s, g) => s + g.length, 0), 1546);
  assert.equal(byNature.size, 4);
});

test("inelegível volta nomeado e não derruba os elegíveis do bloco", () => {
  const { byNature, failures } = partitionAggregateBatch([
    rec("a", "TAR PIX QR CODE SAFRAPAY"),
    rec("b", "TRANSF ENTRE CONTAS SAFRA"),
    rec("c", "PIX RECEBIDO CLIENTE"),
    rec("d", "RESUMO VENDAS CARTAO DEB SAFRAPAY ELO", "ignorado")
  ], "acknowledge");
  assert.deepEqual([...byNature.values()].flat().map((r) => r.id), ["a"]);
  assert.equal(failures.length, 3);
  assert.match(failures[0].error, /transferências/);
  assert.match(failures[2].error, /não duplica/);
});

test("preparador não coloca transferência interna nos prontos", () => {
  const record = (id: string, description: string): FinancialRecord => ({
    id, date: "2026-12-10", description, amount: -100,
    direction: "saída", category: "x", source: "Safra", status: "pendente"
  });
  const preparer = buildBatchPreparer([
    record("a", "TAR PIX QR CODE SAFRAPAY"),
    record("b", "TRANSF ENTRE CONTAS SAFRA")
  ], new Map());
  assert.deepEqual(preparer.agregados.map((r) => r.id), ["a"]);
  assert.equal(preparer.revisao.length, 1);
  assert.match(preparer.revisao[0].reason, /transferências/);
});

test("reconhecimento parcial conta o que entrou e nomeia a falha", async () => {
  const record = (id: string): FinancialRecord => ({
    id, date: "2026-12-10", description: "TAR PIX QR CODE SAFRAPAY", amount: -1,
    direction: "saída", category: "x", source: "Safra", status: "pendente"
  });
  const preparer = buildBatchPreparer([record("a"), record("b")], new Map());
  const results = await runBatchPreparer(preparer, {
    conferir: async () => [],
    baixar: async () => [],
    reconhecerAgregados: async () => ({ okIds: ["a"], errors: ["b: já está ignorado"] })
  });
  assert.equal(results.agregadosOk, 1);
  assert.match(batchPreparerSummary(preparer, results), /1\/2 agregado\(s\) reconhecido\(s\) — 1 falha/);
});
