import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { normalizeRubiColor, rubiColorStorageKey } from "../lib/rubi-color";

test("cor livre da Rubi: qualquer cor, luminância legível, chave por workspace", () => {
  assert.equal(normalizeRubiColor(null), "#c2694a");
  assert.equal(normalizeRubiColor("vermelho"), "#c2694a");
  const dark = normalizeRubiColor("#0a0a2e");
  const light = normalizeRubiColor("#ffffff");
  const lum = (hex: string) => { const n = parseInt(hex.slice(1), 16); return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; };
  assert.ok(lum(dark) >= 0.3, "cor escura clareia o brilho");
  assert.ok(lum(light) <= 0.87, "cor clara escurece o brilho");
  assert.notEqual(rubiColorStorageKey("mundo_sabor_qa"), rubiColorStorageKey("rsbuild-central"));
  const center = readFileSync("app/components/ai/rubi-command-center.tsx", "utf8");
  assert.match(center, /type="color"/);
  assert.match(center, /applyRubiColor\(workspaceKey/);
  const css = readFileSync("app/components/ai/assistant-motion.css", "utf8");
  assert.match(css, /\.rs-rubi-halo \{ stroke: var\(--rubi-accent/);
});
