import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const view = readFileSync("app/components/finance/precificacao-view.tsx", "utf8");
const css = readFileSync("app/globals.css", "utf8");

test("botão por item e geral compartilham o líquido com aria-busy", () => {
  assert.ok((view.match(/sync-liquid-btn/g)?.length ?? 0) >= 2);
  assert.ok(view.includes("aria-busy={itemSync[p.omieCode]?.status === \"syncing\"}"));
  assert.ok(view.includes("data-sync-state={itemSync[p.omieCode]?.status ?? \"idle\"}"));
});

test("nível oscila indeterminado, sucesso completa e reduced-motion é estático", () => {
  assert.ok(css.includes("@keyframes syncLiquidLevel"));
  assert.ok(css.includes("@keyframes syncLiquidWave"));
  assert.ok(css.includes('.sync-liquid-btn[data-sync-state="success"] .sync-liquid-fill'));
  assert.ok(css.includes("animation: none;\n    height: 55%;"));
});
