import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = process.cwd();
const tab = readFileSync(join(root, "app/components/finance/conciliacao/tab-unmatched.tsx"), "utf8");
const dialog = readFileSync(join(root, "app/components/ui/confirm-dialog.tsx"), "utf8");

test("confirmar conferência usa modal da plataforma, nunca window.confirm", () => {
  assert.doesNotMatch(tab, /window\.confirm/);
  assert.match(tab, /ConfirmDialog/);
  assert.match(tab, /setPendingConference\(\{ record, title: quickTitle\.title \}\)/);
});

test("modal resume movimento, título, valor e memória antes de confirmar", () => {
  assert.match(tab, /Movimento bancário/);
  assert.match(tab, /Título já liquidado no Omie/);
  assert.match(tab, /Memória do match/);
  assert.match(tab, /matchMemory\(pendingConference\.record, pendingConference\.title\)/);
  assert.match(tab, /sem gerar nova baixa/);
});

test("erro fica visível no modal e sucesso fecha com feedback da mesa", () => {
  assert.match(tab, /setConferenceError\(error instanceof Error/);
  assert.match(tab, /error=\{conferenceError\}/);
  assert.match(dialog, /role="alert"/);
  assert.match(dialog, /busy/);
});
