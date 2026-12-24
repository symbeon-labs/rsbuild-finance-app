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

test("barra de filtros agrupada, ativa visível e recolhível sem esconder situação/banco", () => {
  const css = readFileSync(join(root, "app/globals.css"), "utf8");
  assert.match(tab, /desk-filters/);
  assert.match(tab, /Situação do match/);
  assert.match(tab, /Banco \/ conta/);
  assert.match(tab, /activeFilterCount/);
  assert.match(tab, /Limpar\{activeFilterCount/);
  assert.match(tab, /aria-expanded=\{showMoreFilters\}/);
  assert.match(css, /\.desk-field\.is-active/);
  assert.match(css, /\.desk-filters-more\{display:none/); assert.match(css, /\.desk-filters-more\.is-open\{display:grid\}/);
});
