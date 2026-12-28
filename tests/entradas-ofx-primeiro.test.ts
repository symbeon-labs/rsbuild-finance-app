import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const workspace = readFileSync("app/workspaces/operational-workspace.tsx", "utf8");
const omie = readFileSync("app/components/finance/omie-read-only-view.tsx", "utf8");

test("Entradas: importar extrato OFX vem antes dos títulos do Omie", () => {
  assert.ok(workspace.indexOf("<ImportacoesView") < workspace.indexOf("<OmieReadOnlyView"));
});

test("Títulos do mês compacto com filtro busca/status/mês/pagar-receber", () => {
  assert.match(omie, /aria-label="Buscar títulos"/);
  assert.match(omie, /aria-label="Status dos títulos"/);
  assert.match(omie, /aria-label="Mês dos títulos"/);
  assert.match(omie, />A pagar</);
  assert.match(omie, />A receber</);
  assert.match(omie, /<details open=\{filtering\}>/);
  assert.doesNotMatch(omie, /className="metric-card"/);
  assert.match(omie, /statusLabel\(row\.status\)/);
});

test("Documentos reflete extratos já importados sem duplicar movimentos", () => {
  const api = readFileSync("app/api/data-intake/route.ts", "utf8");
  const panel = readFileSync("app/components/finance/data-intake-panel.tsx", "utf8");
  assert.match(api, /importedStatements/);
  assert.match(api, /financial_records/);
  assert.match(panel, /Extrato importado/);
  assert.match(panel, /sem duplicar/);
  assert.match(panel, /statementsIn\(bank, folder\)/);
});
