import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const topbar = readFileSync("app/components/shell/topbar.tsx", "utf8");
const css = readFileSync("app/topbar-modern.css", "utf8");
const workspace = readFileSync("app/workspaces/operational-workspace.tsx", "utf8");
test("topbar moderna agrupa ações e integra voltar sem faixa vazia", () => {
  assert.match(topbar, /topbar-actions/);
  assert.match(topbar, /onBackToControl/);
  assert.doesNotMatch(workspace, /holding-context-band/);
  assert.match(css, /backdrop-filter:blur/);
  assert.match(css, /flex-direction:row!important/);
});
