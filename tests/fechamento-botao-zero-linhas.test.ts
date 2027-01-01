import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const panel = readFileSync(
  "app/components/finance/return-spreadsheet-panel.tsx",
  "utf8"
);

test("fechamento: botão Baixar desabilita com zero linhas nos dois lados", () => {
  // sideBlock é compartilhado por Pagar e Receber: uma regra só.
  assert.match(panel, /disabled=\{!data\.rows \|\| busy !== null\}/);
  // Baixa já exportada não reabilita o botão (defeito do operador homologador:
  // Receber com 0 linhas e 1 já exportada ficava clicável).
  assert.doesNotMatch(panel, /disabled=\{\(!data\.rows && !data\.excludedAlreadyExported\)/);
});

test("fechamento: motivo do botão desabilitado é visível", () => {
  assert.match(panel, /Sem baixa nova elegível para exportar neste lado/);
  assert.match(panel, /aria-describedby=\{!data\.rows \? `sem-linhas-\$\{side\}` : undefined\}/);
});
