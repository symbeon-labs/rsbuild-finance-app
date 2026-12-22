import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const helper = readFileSync(join(process.cwd(), "lib/pwa/critical-operation.ts"), "utf8");
const workspace = readFileSync(
  join(process.cwd(), "app/workspaces/operational/use-operational-workspace.ts"),
  "utf8"
);

test("critical-operation coordinator uses a counter and always releases in finally", () => {
  assert.match(helper, /activeOperations\s*\+=\s*1/);
  assert.match(helper, /activeOperations\s*=\s*Math\.max\(0, activeOperations - 1\)/);
  assert.match(helper, /finally\s*\{/);
  assert.match(helper, /rsbuild:critical-operation/);
  assert.match(helper, /rsbuildCriticalOperation\s*=\s*"true"/);
  assert.match(helper, /delete document\.documentElement\.dataset\.rsbuildCriticalOperation/);
});

test("financial import, reconciliation and settlement handlers hold the PWA reload guard", () => {
  const handlers = [
    ["async function handleFile", "Leitura de arquivo bancário"],
    ["async function confirmImport", "Persistência de importação bancária"],
    ["async function handleOmieImportPersist", "Importação de movimentos Omie"],
    ["async function handleReconciliationDecision", "Decisão de conciliação"],
    ["async function persistImportedTitles", "Persistência de títulos Omie"],
    ["async function handleImportTitlesFileData", "Leitura de planilha de títulos"],
    ["async function handleConfirmSettlementInSession", "Baixa em lote de títulos"],
    // handleConfirmSingleTitleSettlement só abre o modal; quem persiste
    // (e segura o guard) é confirmPendingSettlement.
    ["async function confirmPendingSettlement", "Baixa individual de título"]
  ];

  for (const [signature, label] of handlers) {
    const start = workspace.indexOf(signature);
    assert.notEqual(start, -1, `handler ausente: ${signature}`);
    const nextFunction = workspace.indexOf("\n  async function ", start + signature.length);
    const end = nextFunction === -1 ? workspace.length : nextFunction;
    const body = workspace.slice(start, end);
    assert.ok(body.includes(`withCriticalOperation("${label}"`), `guard ausente: ${signature}`);
    assert.ok(body.includes("});"), `encerramento do guard ausente: ${signature}`);
  }
});
