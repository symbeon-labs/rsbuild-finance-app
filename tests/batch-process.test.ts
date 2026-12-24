import test from "node:test";
import assert from "node:assert/strict";
import { buildBatchPreparer } from "../lib/batch-match-plan";
import { createBatchPauseControl, finishBatchProcess, initialBatchProcess, updateBatchStep } from "../lib/batch-process";

test("processo do lote: etapas na ordem, grupos e vazios nomeados", () => {
  const p = buildBatchPreparer([], new Map());
  const s = initialBatchProcess(p);
  assert.deepEqual(s.steps.map((x) => x.id),
    ["preparar", "grupos", "conferencias", "reconhecimentos", "baixas", "concluir"]);
  assert.equal(s.steps[0].status, "concluido");
  assert.equal(s.steps[2].status, "vazio");
  const running = updateBatchStep(s, "conferencias", { status: "executando", done: 40 });
  assert.equal(running.steps[2].done, 40);
  const done = finishBatchProcess(running, "40/40 conferências.");
  assert.equal(done.finished, true);
  assert.equal(done.steps[5].status, "concluido");
  assert.match(done.summary, /40\/40/);
});

test("pausa espera entre blocos e retomada libera sem perder estado", async () => {
  const seen: boolean[] = [];
  const control = createBatchPauseControl((paused) => seen.push(paused));
  control.pause();
  let released = false;
  const waiting = control.waitIfPaused().then(() => { released = true; });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(released, false);
  control.resume();
  await waiting;
  assert.equal(released, true);
  assert.deepEqual(seen, [true, false]);
});
