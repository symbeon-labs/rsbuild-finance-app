import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync("app/globals.css", "utf8");
const block = css.slice(css.indexOf("Transição recolhida"));

test("sidebar: largura e margem na mesma spring, conteúdo não desliza no hover", () => {
  assert.match(block, /--sb-spring: cubic-bezier\(0\.22, 1, 0\.36, 1\)/);
  assert.match(block, /width var\(--sb-dur\) var\(--sb-spring\),\s*margin-right var\(--sb-dur\) var\(--sb-spring\),\s*padding-inline var\(--sb-dur\) var\(--sb-spring\),\s*box-shadow var\(--sb-dur\) var\(--sb-spring\)/);
  assert.match(block, /margin-right: calc\(var\(--sb-rail\) - var\(--sb-open\)\)/);
  // largura expandida única: hover e fixada iguais
  assert.match(block, /\.sidebar \{[^}]*width: var\(--sb-open\)/);
});

test("sidebar: rótulos e base desvanecem, sem display none/revert no caminho", () => {
  assert.doesNotMatch(block, /display: none/);
  assert.doesNotMatch(block, /display: revert/);
  assert.match(block, /\.sidebar \.sidebar-label-text \{[^}]*opacity: 1/);
  assert.match(block, /sidebar-collapsed:not\(:hover\)[^}]*\.sidebar-label-text \{[^}]*max-width: 0;[^}]*opacity: 0/);
  assert.match(block, /\.sidebar \.sidebar-bottom \{[^}]*max-height: 300px/);
  assert.match(block, /\.sidebar \.brand-tagline \{[^}]*max-height: 24px/);
});

test("sidebar: ícone, altura e banner transitam; reduced-motion respeitado", () => {
  assert.match(block, /\.sidebar \.nav-icon[^}]*transition:/);
  assert.match(block, /min-height var\(--sb-dur\) var\(--sb-spring\)/);
  assert.match(block, /\.sidebar \.brand-header \{[^}]*transition:/);
  assert.match(block, /prefers-reduced-motion: reduce\) \{[\s\S]*?transition: none/);
});
