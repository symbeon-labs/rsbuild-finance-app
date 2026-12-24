import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = process.cwd();
const tab = readFileSync(join(root, "app/components/finance/conciliacao/tab-unmatched.tsx"), "utf8");
const dialog = readFileSync(join(root, "app/components/ui/dialog.tsx"), "utf8");
const uiCss = readFileSync(join(root, "app/components/ui/ui.css"), "utf8");

test("diálogo abre no topo, dentro da viewport, com rolagem interna", () => {
  // Foco inicial não rola até os botões: título nasce visível.
  assert.match(dialog, /root\.scrollTop = 0/);
  assert.match(dialog, /root\?\.focus\(\{ preventScroll: true \}\)/);
  assert.doesNotMatch(dialog, /\(items\[0\] \?\? root\)\?\.focus\(\)/);
  // Altura presa à viewport dinâmica (celular/desktop), rolagem interna.
  assert.match(uiCss, /\.rs-dialog \{[^}]*max-height: min\(calc\(100dvh - 32px\), 720px\)/);
  assert.match(uiCss, /\.rs-dialog \{[^}]*overflow: auto/);
  assert.match(uiCss, /\.rs-dialog \{[^}]*box-sizing: border-box/);
});

test("título da lista deriva dos grupos do recorte, mesma fonte do lote", () => {
  assert.match(tab, /const exactConferenceCount = preparer\.conferir\.items\.length/);
  assert.match(tab, /const exactReadyCount = exactConferenceCount \+ preparer\.baixar\.items\.length/);
  assert.doesNotMatch(tab, /ctx\.kpis\.titlesConferenceCount/);
  assert.doesNotMatch(tab, /ctx\.kpis\.titlesReadyCount/);
});
