import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  BATCH_RECONCILIATION_ANCHOR_ID,
  BATCH_TABLE_PAGE_SIZE,
  batchFlowCounters,
  batchScopeRecords,
  planBatchOpen,
  selectAllFiltered,
  toggleBatchSelection,
  visibleBatchRows
} from "../lib/batch-reconciliation-selection.js";

const root = process.cwd();

test("abrir conciliação com lote grande preserva seleção e mira a mesa", () => {
  const ledgerIds = Array.from({ length: 4087 }, (_, index) => `mov-${index}`);
  const selectedIds = ledgerIds.slice(0, 4085);
  const plan = planBatchOpen({ selectedIds, ledgerIds, canOpenReconciliation: true });
  assert.equal(plan.status, "open");
  if (plan.status === "open") {
    assert.equal(plan.ids.length, 4085);
    assert.equal(plan.targetSection, "conciliacao");
    assert.equal(plan.anchorId, BATCH_RECONCILIATION_ANCHOR_ID);
    assert.match(plan.feedback, /4085/);
  }
});

test("abrir conciliação bloqueado explica o motivo em vez de botão morto", () => {
  const semModulo = planBatchOpen({ selectedIds: ["a"], ledgerIds: ["a"], canOpenReconciliation: false });
  assert.equal(semModulo.status, "blocked");
  assert.match(semModulo.feedback, /não está liberado/);

  const semSelecao = planBatchOpen({ selectedIds: [], ledgerIds: ["a"], canOpenReconciliation: true });
  assert.equal(semSelecao.status, "blocked");
  assert.match(semSelecao.feedback, /Selecione ao menos uma/);
});

test("tabela do lote pagina em vez de renderizar milhares de linhas", () => {
  const rows = Array.from({ length: 4085 }, (_, index) => index);
  assert.equal(visibleBatchRows(rows, BATCH_TABLE_PAGE_SIZE).length, 100);
  assert.equal(visibleBatchRows(rows, 200).length, 200);
  assert.equal(visibleBatchRows(rows, Number.NaN).length, BATCH_TABLE_PAGE_SIZE);
});

test("lote unificado na mesa: filtro, seleção e preparador sem tela duplicada", () => {
  const tab = readFileSync(join(root, "app/components/finance/conciliacao/tab-unmatched.tsx"), "utf8");
  const workspace = readFileSync(join(root, "app/workspaces/operational-workspace.tsx"), "utf8");
  assert.match(tab, /batchScopeRecords\(filteredUnmatchedBank, batchSelectedIds\)/);
  assert.match(tab, /buildBatchPreparer\(batchScope/);
  assert.match(tab, /Selecionar visíveis/);
  assert.match(tab, /para o lote/);
  assert.doesNotMatch(workspace, /OperacoesLoteView|Lote — selecionar movimentações/);
  assert.match(workspace, /id="mesa-conciliacao"/);
});

test("preparador dentro da seleção do recorte; sem seleção, recorte inteiro", () => {
  const filtered = [{id:"a"},{id:"b"},{id:"c"}];
  assert.deepEqual(batchScopeRecords(filtered, []).map(r=>r.id), ["a","b","c"]);
  assert.deepEqual(batchScopeRecords(filtered, ["b","fora"]).map(r=>r.id), ["b"]);
  assert.deepEqual(selectAllFiltered(["x"], ["a","b"]), ["x","a","b"]);
  assert.deepEqual(toggleBatchSelection(["a"], "a", false), []);
  assert.equal(batchFlowCounters({period:4087,pending:2062,filtered:100,selectedInScope:3,selectedTotal:3}).scope, 3);
  assert.equal(batchFlowCounters({period:4087,pending:2062,filtered:100,selectedInScope:100,selectedTotal:0}).scope, 100);
});
