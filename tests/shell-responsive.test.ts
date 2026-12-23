import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const layout = readFileSync("app/layout.tsx", "utf8");
const css = readFileSync("app/shell-responsive.css", "utf8");
const identity = readFileSync("app/components/shell/workspace-identity-header.tsx", "utf8");

test("shell: geometria autoritativa entra por último e define camadas", () => {
  assert.ok(layout.indexOf('import "./shell-responsive.css"') > layout.indexOf('import "./topbar-modern.css"'));
  assert.match(css, /--shell-rail: 84px/);
  assert.match(css, /--shell-open: 248px/);
  assert.match(css, /\.topbar \{[^}]*z-index: 30/);
  assert.match(css, /> \.sidebar \{[^}]*z-index: 40/);
  assert.match(css, /sidebar-collapsed:hover,[\s\S]*?z-index: 70/);
  assert.match(css, /\.rs-rubi-anchor \{\s*z-index: 80/);
});

test("shell: expansão cobre sem empurrar conteúdo", () => {
  assert.match(css, /width: var\(--shell-open\);\s*margin-right: calc\(var\(--shell-rail\) - var\(--shell-open\)\)/);
  assert.match(css, /> \.main-area \{[^}]*min-width: 0/);
  assert.match(css, /overflow-x: clip/);
});

test("shell: tablet estreita abertura e quebra topbar/card", () => {
  assert.match(css, /@media \(min-width: 761px\) and \(max-width: 1180px\)[\s\S]*?--shell-open: 232px/);
  assert.match(css, /@media \(min-width: 761px\) and \(max-width: 900px\)[\s\S]*?\.workspace-identity-header \{\s*grid-template-columns: minmax\(0, 1fr\)/);
});

test("shell: celular sem parede sticky, faixas roláveis e alvos de 44px", () => {
  const mobile = css.slice(css.indexOf("@media (max-width: 760px)"));
  assert.match(mobile, /> \.sidebar \{\s*position: static/);
  assert.match(mobile, /\.sidebar-toggle \{\s*display: none/);
  assert.match(mobile, /\.module-switcher-container,[\s\S]*?\.nav-list,[\s\S]*?\.sidebar-bottom \{[^}]*overflow-x: auto/);
  assert.match(mobile, /min-height: 44px/);
  assert.match(mobile, /\.topbar-period select \{[^}]*font-size: 16px/);
  assert.match(mobile, /\.rubi-orbit-stage \{[^}]*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
});

test("card de apresentação não usa min-width rígido nem selo nowrap", () => {
  assert.doesNotMatch(identity, /minWidth: 150|flex: "1 1 260px"|whiteSpace: "nowrap"/);
  assert.match(identity, /workspace-identity-banner/);
  assert.match(css, /\.workspace-identity-badge \{[^}]*white-space: normal/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});
