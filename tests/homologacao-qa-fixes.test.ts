import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildLocalRubiAssistReply, stripRubiMarkdown } from "../lib/rubi-context";

test("Rubi contexto local sem markdown cru", () => {
  const reply = buildLocalRubiAssistReply("oi", { companyName: "Mundo do Sabor QA", currentSection: "conciliacao" } as never);
  assert.ok(!reply.reply.includes("**"));
  assert.equal(stripRubiMarkdown("**a** `b`\n# c\n- d"), "a b\nc\n• d");
});

test("Central não mostra zero enquanto carrega e relê ao voltar", () => {
  const hook = readFileSync("app/workspaces/operational/use-operational-workspace.ts", "utf8");
  assert.match(hook, /opsStatsLoading \? undefined/);
  assert.match(hook, /centralVisitRef/);
  assert.match(hook, /refreshTitlesAndRecordsFromServer\(\)/);
  const home = readFileSync("app/components/executive/operational-workspace-home-view.tsx", "utf8");
  assert.match(home, /Painel do dia carregando/);
});

test("Precificação explica produtos fora da tabela", () => {
  const view = readFileSync("app/components/finance/precificacao-view.tsx", "utf8");
  assert.match(view, /sem preço nesta tabela/);
  assert.match(view, /de .* produtos\)/);
});
