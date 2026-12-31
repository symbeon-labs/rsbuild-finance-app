import test from "node:test";
import assert from "node:assert/strict";
import { contrastRatio, deriveAccessibleAccent } from "../lib/color-contrast";

test("ação do Mundo do Sabor escurece até 4,5:1 sobre branco", () => {
  const tokens = deriveAccessibleAccent("#E56A2F", "sand");
  assert.ok(contrastRatio(tokens.action, "#FFFFFF") >= 4.5);
  assert.ok(contrastRatio(tokens.text, tokens.soft) >= 4.5);
});

test("violeta do Hub Açaí já atende e permanece a cor de ação", () => {
  const tokens = deriveAccessibleAccent("#7C3AED", "sand");
  assert.equal(tokens.action, "#7C3AED");
  assert.ok(contrastRatio(tokens.action, "#FFFFFF") >= 4.5);
});

test("texto de acento no tema escuro atende 4,5:1 sobre a superfície", () => {
  const tokens = deriveAccessibleAccent("#E56A2F", "dark");
  assert.ok(contrastRatio(tokens.text, "#1E2024") >= 4.5);
  assert.ok(contrastRatio(tokens.action, "#FFFFFF") >= 4.5);
});

test("acento da sidebar (Nutrir verde, Hub roxo) legível sobre fundo escuro", () => {
  for (const brand of ["#1F7A4D", "#7C3AED", "#B5583C"]) {
    const tokens = deriveAccessibleAccent(brand, "dark");
    assert.ok(contrastRatio(tokens.text, "#1E2024") >= 4.5, brand);
  }
});
