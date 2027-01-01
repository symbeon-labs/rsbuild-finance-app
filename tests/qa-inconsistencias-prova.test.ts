import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decodeImportText, encodeWindows1252 } from "../lib/finance";
import { buildGovernanceSummary } from "../lib/rubi-governance";
import { suggestionSummary } from "../lib/reconciliation-candidates";
import { contrastRatio } from "../lib/color-contrast";

const read = (path: string) => readFileSync(path, "utf8");

test("governança formata hora em America/Bahia, não UTC do servidor", () => {
  const items = buildGovernanceSummary({
    organizationId: "org-1", isCentral: false, grants: [], proposals: [],
    audit: [{ event_type: "rubi.wake", occurred_at: "2026-12-24T19:02:00.000Z" }],
    instances: { total: 0, workspaces: [], scope: "workspace" },
  });
  const wake = items.find((i) => i.key === "despertar");
  assert.match(JSON.stringify(wake), /16:02/);
  assert.doesNotMatch(JSON.stringify(wake), /19:02/);
});

test("Entradas repara extrato duplamente codificado sem tocar texto válido", () => {
  const mojibake = Buffer.from("Descrição;Ação;São Paulo", "utf8").toString("latin1");
  assert.equal(decodeImportText(new TextEncoder().encode(mojibake)), "Descrição;Ação;São Paulo");
  assert.equal(decodeImportText(new TextEncoder().encode("Descrição;Ação")), "Descrição;Ação");
  assert.equal(decodeImportText(encodeWindows1252("Descrição;Ação")), "Descrição;Ação");
});

test("atenção nasce da mesma fonte da mesa: elegível sem sugestão", () => {
  const summary = suggestionSummary([
    { id: "1", date: "2026-12-01", description: "PIX cliente", amount: 10, direction: "entrada", category: "", source: "Banco", status: "pendente" },
    { id: "2", date: "2026-12-01", description: "TARIFA PIX", amount: -1, direction: "saída", category: "", source: "Banco", status: "pendente" },
  ] as never, [], [], []);
  assert.equal(summary.attentionCount, 1);
  assert.equal(summary.suggestedCount, 0);
});

test("contagens só aparecem com todas as fontes lidas", () => {
  const hook = read("app/workspaces/operational/use-operational-workspace.ts");
  assert.match(hook, /opsStatsLoading = !modulesResolved \|\| isLoadingRecords \|\| isLoadingTitles \|\| isLoadingOmieRecords \|\| isLoadingProofs \|\| isLoadingOrders/);
  assert.match(hook, /attentionCount: suggestion\.attentionCount/);
  const desk = read("app/components/finance/conciliacao-view.tsx");
  assert.match(desk, /countsLoading \? "—"/);
  assert.match(desk, /sem número transitório/);
});

test("exato não duplica botão entre linha e detalhe; alçada única", () => {
  const tab = read("app/components/finance/conciliacao/tab-unmatched.tsx");
  assert.match(tab, /duplicateOfRowAction/);
  assert.match(tab, /batchNeedsExecutive/);
  assert.match(tab, /quickIsExact \|\| canApproveDiscrepantMatch\(role\)/);
  const route = read("app/api/reconciliation/bank-suggestions/confirm/route.ts");
  // P0 A1: alçada derivada no servidor, nunca do body.status do cliente.
  assert.doesNotMatch(route, /body\.status/);
  assert.match(route, /authorizeBankSettlement\(/);
});

test("badges de atenção têm contraste legível", () => {
  const css = read("app/globals.css");
  assert.match(css, /\.badge-yellow, \.badge-amber \{\s+background: var\(--warning-soft\);\s+color: var\(--warning-text\);/);
  assert.ok(contrastRatio("#92400E", "#FEF3E2") >= 4.5);
});
