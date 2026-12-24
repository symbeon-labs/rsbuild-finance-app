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

test("cor escolhida tinge a Rubi em si, padrão original sem escolha, olhos AA", () => {
  const css = readFileSync("app/components/ai/assistant-motion.css", "utf8");
  const sprite = readFileSync("app/components/ai/pet-sprite.tsx", "utf8");
  const lib = readFileSync("lib/rubi-color.ts", "utf8");
  // Corpo/casca do sprite original misturam a cor escolhida.
  for (const cls of ["rs-rubi-body-stop-hi", "rs-rubi-body-stop-mid", "rs-rubi-rim-stop-hi"]) {
    assert.match(sprite, new RegExp(cls));
    assert.match(css, new RegExp(`\\.${cls} \\{ stop-color: color-mix\\(in srgb, var\\(--rubi-accent[^}]*var\\(--rubi-tint-strength`));
  }
  // Sem escolha salva: força 0% (original), e sync não grava o padrão.
  assert.match(lib, /chosen \? RUBI_TINT_STRENGTH : "0%"/);
  assert.match(lib, /export function syncRubiColor/);
  const center = readFileSync("app/components/ai/rubi-command-center.tsx", "utf8");
  assert.match(center, /syncRubiColor\(workspaceKey\)/);
  // Olhos brancos sólidos por cima do corpo tingido.
  assert.match(css, /\.rs-rubi-eyes-open \{\s*fill: #FFF8F4;/);
  // Contraste AA do olho branco sobre o pior corpo tingido: cor mais
  // clara permitida (luminância 0.85) a 30% sobre o stop mais claro.
  const mix = (accent: number[], base: number[], p: number) => accent.map((v, i) => v * p + base[i] * (1 - p));
  const relLum = (rgb: number[]) => rgb.reduce((sum, v, i) => {
    const c = v / 255; const lin = c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    return sum + [0.2126, 0.7152, 0.0722][i] * lin;
  }, 0);
  const worstBody = mix([255, 255, 140], [0x2e, 0x30, 0x36], 0.30);
  const contrast = (relLum([255, 248, 244]) + 0.05) / (relLum(worstBody) + 0.05);
  assert.ok(contrast >= 4.5, `contraste do olho ${contrast.toFixed(2)} >= 4.5`);
});

test("opção Original remove a escolha e volta ao intacto, selecionada quando ativa", () => {
  const lib = readFileSync("lib/rubi-color.ts", "utf8");
  assert.match(lib, /export function resetRubiColor/);
  assert.match(lib, /localStorage\.removeItem\(rubiColorStorageKey\(workspaceKey\)\)/);
  assert.match(lib, /paintRubiColor\(RUBI_DEFAULT_COLOR, false\)/);
  const center = readFileSync("app/components/ai/rubi-command-center.tsx", "utf8");
  // Original é a primeira opção do seletor, com amostra e estado visível.
  assert.ok(center.indexOf("rubi-color-original") < center.indexOf("RUBI_COLOR_PRESETS.map"));
  assert.match(center, /aria-pressed=\{rubiOriginal\}/);
  assert.match(center, /resetRubiColor\(workspaceKey\)/);
  assert.match(center, /hasRubiColorChoice\(workspaceKey\)/);
});
