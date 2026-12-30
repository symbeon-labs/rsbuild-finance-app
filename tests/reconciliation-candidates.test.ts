import assert from "node:assert/strict";
import test from "node:test";
import {
  buildTitleCandidates, resolveTenantReconciliationConfig, suggestionSummary, tenantConfigFromJson,
  DEFAULT_TENANT_RECONCILIATION_CONFIG,
} from "../lib/reconciliation-candidates";

const record = (over: any = {}) => ({
  id: "r1", date: "2026-11-10", description: "PIX MARINHO NORDESTE", amount: 100,
  direction: "entrada", status: "pendente", ...over,
});
const title = (over: any = {}) => ({
  id: "t1", documentNumber: "12345", customerName: "MARINHO NORDESTE LTDA", amount: 100,
  dueDate: "2026-11-12", status: "pendente", category: "receivable", ...over,
});

test("Central e mesa: mesmo motor, mesmos números", () => {
  const records = [record(), record({ id: "r2", description: "PIX DESCONHECIDO XYZ", amount: 50 })];
  const titles = [title()];
  const central = suggestionSummary(records as any, titles as any);
  const mesa = suggestionSummary(records as any, titles as any);
  assert.equal(central.suggestedCount, mesa.suggestedCount);
  assert.equal(central.readyCount, 1);
  assert.equal(central.suggestedCount, 1);
});

test("régua única: config local não redefine janela/tolerância (lote 4)", () => {
  // Janela é a da fachada em toda superfície: config do navegador não
  // encolhe nem alarga contra Rubi/servidor.
  const far = [title({ dueDate: "2026-11-20" })];
  assert.equal(buildTitleCandidates([record()] as any, far as any).size, 1);
  assert.equal(buildTitleCandidates([record()] as any, far as any, [], { windowDays: 3 }).size, 1);
  assert.equal(buildTitleCandidates([record()] as any, far as any, [], { windowDays: 60 }).size, 1);
  // Recorte de histórico segue personalizável: baixado fora.
  const settled = [title({ status: "baixado" })];
  assert.equal(buildTitleCandidates([record()] as any, settled as any).size, 1);
  assert.equal(buildTitleCandidates([record()] as any, settled as any, [], { includeSettledTitles: false }).size, 0);
  // Tolerância é a da fachada: config zero não muda o aproximado.
  const approx = [title({ amount: 103 })];
  assert.equal(buildTitleCandidates([record()] as any, approx as any).size, 1);
  assert.equal(buildTitleCandidates([record()] as any, approx as any, [], { approxTolerancePercent: 0, approxToleranceFloor: 0 }).size, 1);
});

test("config inválida cai no default seguro", () => {
  for (const bad of [null, undefined, "x", 42, [], { windowDays: "abc" }, { windowDays: NaN }, { candidateLimit: -5 }, { windowDays: 9999 }]) {
    const config = resolveTenantReconciliationConfig(bad);
    assert.ok(config.windowDays >= 0 && config.windowDays <= 60);
    assert.ok(config.candidateLimit >= 1 && config.candidateLimit <= 10);
    assert.ok(Array.isArray(config.ignoredIdentityTokens));
  }
  assert.equal(resolveTenantReconciliationConfig({ windowDays: "abc" }).windowDays, DEFAULT_TENANT_RECONCILIATION_CONFIG.windowDays);
  assert.deepEqual(tenantConfigFromJson("{quebrado"), resolveTenantReconciliationConfig(undefined));
  assert.equal(tenantConfigFromJson('{"windowDays":7}').windowDays, DEFAULT_TENANT_RECONCILIATION_CONFIG.windowDays);
  // Fluxo não quebra com config lixo:
  assert.equal(suggestionSummary([record()] as any, [title()] as any, [], [], "lixo" as any).readyCount, 1);
});

test("título liquidado saldo zero casa exato pelo valor pago/original", () => {
  const settled = [title({ status: "baixado", balance: 0, paidAmount: 100 })];
  const map = buildTitleCandidates([record()] as any, settled as any);
  assert.equal(map.size, 1);
  assert.equal(map.get("r1")?.[0].confidence, "exato");
  assert.equal(map.get("r1")?.[0].amountDifference, 0);
});

test("identidade por CPF/CNPJ casa mesmo com razão social divergente", () => {
  const rec = [record({ description: "PIX RECEBIDO SAFRAPAY BOM GRAU SORVETES 08.934.743/0007-36" })];
  const tit = [title({ customerName: "RAZAO SOCIAL DIFERENTE SA", customerDoc: "08.934.743/0007-36" })];
  const map = buildTitleCandidates(rec as any, tit as any);
  assert.equal(map.get("r1")?.[0].confidence, "exato");
  assert.ok(map.get("r1")?.[0].evidence.includes("CPF/CNPJ"));
});

test("liquidado usa data da baixa na janela, não vencimento distante", () => {
  const tit = [title({ status: "baixado", balance: 0, paidAmount: 100, dueDate: "2026-12-25", settlementDate: "2026-11-10" })];
  const map = buildTitleCandidates([record()] as any, tit as any);
  assert.equal(map.get("r1")?.[0].confidence, "exato");
  assert.ok(map.get("r1")?.[0].evidence.some((e) => e.startsWith("Baixa até")));
});

test("P0 direção: saída casa com a pagar, nunca com a receber (amount sempre positivo)", () => {
  const saida = [record({ direction: "saida", amount: 100 })];
  const payable = [title({ category: "payable" })];
  const receivable = [title({ category: "receivable" })];
  assert.equal(buildTitleCandidates(saida as any, payable as any).get("r1")?.[0].confidence, "exato");
  assert.equal(buildTitleCandidates(saida as any, receivable as any).size, 0);
});

test("P0 direção: entrada casa com a receber, nunca com a pagar", () => {
  const entrada = [record({ direction: "entrada", amount: 100 })];
  assert.equal(buildTitleCandidates(entrada as any, [title({ category: "receivable" })] as any).size, 1);
  assert.equal(buildTitleCandidates(entrada as any, [title({ category: "payable" })] as any).size, 0);
});
