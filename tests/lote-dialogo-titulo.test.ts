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

test("diálogo do lote é modal fixo na viewport, sem rolar a página", () => {
  // Portal no body: ancestral com transform não prende o fixed na página.
  assert.match(dialog, /createPortal\(/);
  assert.match(dialog, /document\.body/);
  assert.match(uiCss, /\.rs-dialog-backdrop \{[^}]*position: fixed/);
  assert.match(uiCss, /\.rs-dialog-backdrop \{[^}]*inset: 0/);
  assert.match(uiCss, /\.rs-dialog-backdrop \{[^}]*place-items: center/);
  // Ações sempre visíveis no rodapé, mesmo com rolagem interna.
  assert.match(uiCss, /\.rs-dialog-actions \{[^}]*position: sticky/);
  assert.match(uiCss, /\.rs-dialog-actions \{[^}]*bottom: -20px/);
  // Foco preso e Esc fecha seguem no comportamento do diálogo.
  assert.match(dialog, /dialogKeyAction/);
  assert.match(dialog, /aria-modal="true"/);
});

test("título da lista deriva da disposição exata das linhas filtradas", () => {
  assert.match(tab, /const exactDispositions = exactReadyDispositions\(filteredUnmatchedBank, titleCandidatesByBankId\)/);
  assert.match(tab, /const exactCounts = exactReadyCounts\(exactDispositions\)/);
  assert.doesNotMatch(tab, /ctx\.kpis\.titlesConferenceCount/);
  assert.doesNotMatch(tab, /ctx\.kpis\.titlesReadyCount/);
});
