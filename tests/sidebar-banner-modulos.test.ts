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
  assert.match(css, /sidebar-collapsed:not\(:hover\):not\(:focus-within\) \.brand-logo-img/);
});

test("sidebar só mostra módulos ativos/licenciados do workspace", () => {
  assert.match(sidebar, /MODULE_CONFIGS\.filter\(\(m\) => enabledModules\[m\.id\]\)/);
  assert.match(sidebar, /if \(!enabledModules\[item\.module\]\) return false;/);
  assert.match(sidebar, /modulesReady && enabledModules\[activeModule\]/);
});
