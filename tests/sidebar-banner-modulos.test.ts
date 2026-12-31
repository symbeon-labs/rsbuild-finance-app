import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const sidebar = readFileSync("app/components/shell/sidebar.tsx", "utf8");
const css = readFileSync("app/globals.css", "utf8");

test("banner da empresa preservado recolhida e expandida, sem corte", () => {
  assert.match(sidebar, /brand-logo-card/);
  assert.match(sidebar, /companyLogoUrl/);
  assert.doesNotMatch(sidebar, /scale\(1\.16\)/);
  assert.match(css, /\.sidebar \.brand-logo-card \{ background: #ffffff; \}/);
  assert.match(css, /sidebar-collapsed:not\(:hover\):not\(:has\(:focus-visible\)\) \.brand-logo-img/);
});

test("sidebar só mostra módulos ativos/licenciados do workspace", () => {
  assert.match(sidebar, /MODULE_CONFIGS\.filter\(\(m\) => enabledModules\[m\.id\]\)/);
  assert.match(sidebar, /if \(!enabledModules\[item\.module\]\) return false;/);
  assert.match(sidebar, /modulesReady && enabledModules\[activeModule\]/);
});

test("recolhimento fiel ao protótipo: rail padrão, sem pin persistido", () => {
  assert.match(sidebar, /useState\(true\)/);
  assert.doesNotMatch(sidebar, /localStorage\.getItem\("rsbuild-sidebar-collapsed"\)/);
  assert.doesNotMatch(sidebar, /localStorage\.setItem\("rsbuild-sidebar-collapsed"/);
  assert.match(css, /\.sidebar-collapsed \{ width: 84px/);
  assert.match(css, /\.sidebar-collapsed:hover/);
  // clique de mouse não prende expandida; teclado (focus-visible) expande
  assert.doesNotMatch(css, /\.sidebar-collapsed:focus-within/);
  assert.match(css, /\.sidebar-collapsed:has\(:focus-visible\)/);
});

// Rail recolhido: icone 30px e alvo >=44px (print JX 22/12)

test("acentos da sidebar seguem a cor do tema do workspace", () => {
  const brandColor = readFileSync("app/lib/brand-color.ts", "utf8");
  // Token legível sobre fundo escuro alimenta a sidebar de qualquer tenant.
  assert.match(brandColor, /--sidebar-accent/);
  assert.match(brandColor, /deriveAccessibleAccent\(hex, "dark"\)/);
  // Item ativo/hover/foco derivados de --accent-brand, sem ember fixo.
  assert.match(css, /\.sidebar \.nav-item\.active, \.sidebar \.module-tab\.active \{\n  background: linear-gradient\(90deg, color-mix\(in srgb, var\(--accent-brand\)/);
  assert.match(css, /\.sidebar \.nav-item:hover, \.sidebar \.module-tab:hover \{\n  background: color-mix\(in srgb, var\(--accent-brand\)/);
  assert.doesNotMatch(css, /rgba\(234, 88, 12/);
  assert.doesNotMatch(css, /rgba\(225, 29, 72/);
  assert.doesNotMatch(css, /#ea580c/);
});
