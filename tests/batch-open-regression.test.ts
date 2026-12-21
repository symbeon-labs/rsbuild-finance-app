import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  BATCH_RECONCILIATION_ANCHOR_ID,
  BATCH_TABLE_PAGE_SIZE,
  planBatchOpen,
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

test("fluxo lote -> mesa tem âncora, rolagem e feedback no código", () => {
  const lote = readFileSync(join(root, "app/components/finance/operacoes-lote-view.tsx"), "utf8");
  const workspace = readFileSync(join(root, "app/workspaces/operational-workspace.tsx"), "utf8");
  assert.match(lote, /planBatchOpen/);
  assert.match(lote, /Abrindo conciliação/);
  assert.match(lote, /visibleBatchRows\(filtered, visibleLimit\)/);
  assert.match(workspace, /id="mesa-conciliacao"/);
  assert.match(workspace, /scrollIntoView/);
  assert.match(workspace, /navigateTo\("conciliacao"\)/);
});
