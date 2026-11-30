import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  batchSelectionIds,
  resolveBatchReconciliationSelection
} from "../lib/batch-reconciliation-selection.js";
import { filterRecordsByPeriodOption } from "../lib/finance.js";

const root = process.cwd();

test("a seleção do lote inclui itens fora do período e espera o ledger", () => {
  const ledger = [
    { id: "jan", date: "2026-01-15" },
    { id: "nov", date: "2026-11-15" },
    { id: "dup", date: "2026-11-16" }
  ];
  const periodIds = filterRecordsByPeriodOption(
    ledger,
    { option: "current_month" },
    new Date(2026, 10, 30)
  ).map((record) => record.id);

  assert.deepEqual(periodIds, ["nov", "dup"]);

  const handoff = batchSelectionIds(["jan", "nov", "jan", "missing", ""], ledger.map((record) => record.id));
  assert.deepEqual(handoff, ["jan", "nov"]);
  assert.equal(periodIds.includes("jan"), false);

  const waiting = resolveBatchReconciliationSelection({
    selectedIds: handoff,
    unmatchedIds: [],
    isLedgerLoading: true
  });
  assert.equal(waiting.status, "waiting");
  assert.deepEqual(waiting.pendingIds, []);
  assert.equal(waiting.skippedCount, 0);
  assert.equal(waiting.feedback, "");

  const ready = resolveBatchReconciliationSelection({
    selectedIds: handoff,
    unmatchedIds: ["jan", "nov", "other"],
    isLedgerLoading: false
  });
  assert.equal(ready.status, "ready");
  assert.deepEqual(ready.pendingIds, ["jan", "nov"]);
  assert.equal(ready.skippedCount, 0);
  assert.match(ready.feedback, /2 de 2/);

  const clippedToPeriod = resolveBatchReconciliationSelection({
    selectedIds: handoff,
    unmatchedIds: periodIds,
    isLedgerLoading: false
  });
  assert.deepEqual(clippedToPeriod.pendingIds, ["nov"]);
  assert.equal(clippedToPeriod.skippedCount, 1);
});

test("item já conciliado fica de fora e o item fora do período permanece pendente", () => {
  const resolution = resolveBatchReconciliationSelection({
    selectedIds: ["fora-do-periodo", "ja-conciliado", "fora-do-periodo"],
    unmatchedIds: ["fora-do-periodo"],
    isLedgerLoading: false
  });
  assert.equal(resolution.status, "ready");
  assert.deepEqual(resolution.pendingIds, ["fora-do-periodo"]);
  assert.equal(resolution.receivedCount, 2);
  assert.equal(resolution.skippedCount, 1);
  assert.match(resolution.feedback, /1 de 2/);
  assert.match(resolution.feedback, /não estão mais pendentes/);
});

test("sem seleção o lote fica ocioso, mesmo com o ledger carregando", () => {
  const idle = resolveBatchReconciliationSelection({
    selectedIds: ["", ""],
    unmatchedIds: ["jan"],
    isLedgerLoading: true
  });
  assert.equal(idle.status, "idle");
  assert.equal(idle.feedback, "");
  assert.deepEqual(idle.pendingIds, []);
});

test("o workspace usa o ledger completo e não monta o painel antigo de avisos", () => {
  const workspace = readFileSync(join(root, "app/workspaces/operational-workspace.tsx"), "utf8");
  assert.match(workspace, /ledgerRecords=\{records\}/);
  assert.match(workspace, /bankRecords=\{records\}/);
  assert.match(workspace, /isLoadingBankRecords=\{isLoadingRecords\}/);
  assert.doesNotMatch(workspace, /bankRecords=\{filteredRecords\}/);
  assert.doesNotMatch(workspace, /PetNotificationsPanel|pet-notifications-panel/);

  const tower = readFileSync(join(root, "app/workspaces/control-tower-workspace.tsx"), "utf8");
  assert.doesNotMatch(tower, /PetNotificationsPanel|pet-notifications-panel/);
  assert.match(tower, /<AIPetButton/);

  const button = readFileSync(join(root, "app/components/ai/ai-pet-button.tsx"), "utf8");
  assert.match(button, /\.from\("pet_notifications"\)/);
  assert.match(button, /className="rs-rubi-notices"/);
  assert.match(button, /id="rubi-notifications-panel"/);
});
