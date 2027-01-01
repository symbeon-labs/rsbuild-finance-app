import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildReturnPreview,
  classifyReturnItems,
  decisionEvidenceTitleIds,
  missingRequired,
  type ReturnDecisionItem,
} from "../lib/omie/return-spreadsheet";
import { exportFingerprint } from "../lib/export-template";

const base: ReturnDecisionItem = {
  decisionKey: "settlement:1",
  side: "receivable",
  kind: "baixa",
  counterpartyName: "Cliente Exemplo LTDA",
  counterpartyDoc: null,
  category: "Clientes - Revenda",
  bankAccount: "SafraPay Maquineta",
  amountMinor: 10000,
  issueDate: "2026-12-03",
  registrationDate: "2026-12-03",
  dueDate: "2026-12-03",
  forecastDate: null,
  settlementDate: "2026-12-03",
  settlementAmountMinor: 10000,
  interestMinor: null,
  fineMinor: null,
  discountMinor: null,
  reconciliationDate: "2026-12-23",
  observation: null,
  documentType: null,
  documentNumber: "0001",
  installmentNumber: 1,
  installmentCount: 1,
  integrationCode: null,
  titleLinked: true,
  titleSourceSystem: "omie_api",
  titleStatus: "baixado",
  titleOmieStatus: "aberto",
};

test("D3: baixa sem data/valor de recebimento vira exceção nomeada, não linha", () => {
  assert.deepEqual(missingRequired({ ...base, settlementDate: null }),
    ["Data do Recebimento"]);
  assert.deepEqual(missingRequired({ ...base, settlementAmountMinor: null }),
    ["Valor do Recebimento"]);
  assert.deepEqual(missingRequired({ ...base, settlementAmountMinor: 0 }),
    ["Valor do Recebimento"]);
  assert.deepEqual(
    missingRequired({ ...base, side: "payable", settlementDate: null, settlementAmountMinor: null }),
    ["Data do Pagamento", "Valor do Pagamento"]);
  const preview = buildReturnPreview([{ ...base, settlementDate: null }]);
  assert.equal(preview.sides.receivable.rows, 0);
  assert.equal(preview.sides.receivable.exceptions.length, 1);
  assert.match(preview.sides.receivable.exceptions[0].reason,
    /Baixa sem data\/valor registrado não vira linha/);
  assert.equal(preview.sides.receivable.warnings.length, 0,
    "não é warning: é exceção");
});

test("D3: código de integração >20 vira exceção nomeada, nunca omissão silenciosa", () => {
  const longa = { ...base, integrationCode: "x".repeat(21) };
  assert.deepEqual(missingRequired(longa),
    ["Código de Integração (máx. 20 caracteres)"]);
  const classified = classifyReturnItems([longa]);
  assert.equal(classified.valid.length, 0);
  assert.equal(classified.exceptions.length, 1);
  assert.match(classified.exceptions[0].reason, /não é truncado nem omitido/);
  // Ausente continua honesto (célula vazia) e 20 exatos passa.
  assert.deepEqual(missingRequired(base), []);
  assert.deepEqual(missingRequired({ ...base, integrationCode: "x".repeat(20) }), []);
  // Conferência não vira linha: data/valor da baixa não se aplicam a ela.
  assert.deepEqual(missingRequired({
    ...base, kind: "conferencia", settlementDate: null, settlementAmountMinor: null,
  }), []);
});

test("D6: conjunto de conferência expande evidence_title_ids título a título", () => {
  assert.deepEqual(decisionEvidenceTitleIds({
    payable_title_id: "t1",
    evidence_title_ids: ["t1", "t2", "t3"],
  }), ["t1", "t2", "t3"]);
  // Primário entra mesmo se o conjunto não o repetir; duplicado sai.
  assert.deepEqual(decisionEvidenceTitleIds({
    payable_title_id: "t1",
    evidence_title_ids: ["t2", "t2", 42, ""],
  }), ["t1", "t2"]);
  // Sem conjunto: evidência única; sem evidência: vazio.
  assert.deepEqual(decisionEvidenceTitleIds({ receivable_title_id: "r1" }), ["r1"]);
  assert.deepEqual(decisionEvidenceTitleIds({ evidence_title_ids: null }), []);
  assert.deepEqual(decisionEvidenceTitleIds({}), []);

  // Contagem expandida: 1 movimento DDA com 3 títulos liquidados conta 3
  // conferências fora da planilha, não 1.
  const conjunto = ["t1", "t2", "t3"].map((titleId) => ({
    ...base,
    decisionKey: `decision:d1:${titleId}`,
    kind: "conferencia" as const,
    settlementDate: null,
    settlementAmountMinor: null,
  }));
  const preview = buildReturnPreview(conjunto);
  assert.equal(preview.sides.receivable.excludedConferences, 3);
  assert.equal(preview.sides.receivable.rows, 0);

  // Rota busca e expande todos os títulos do conjunto, com chave por título.
  const route = readFileSync("app/api/omie/return-spreadsheet/route.ts", "utf8");
  assert.match(route, /flatMap\(\(row\) => decisionEvidenceTitleIds\(row\)\)/);
  assert.match(route, /decision:\$\{decision\.id\}:\$\{titleId\}/);
});

test("D4: erro ao ler modelo da empresa é fail-closed, sem fallback silencioso", () => {
  const route = readFileSync("app/api/omie/return-spreadsheet/route.ts", "utf8");
  assert.match(route, /if \(tplError\) \{/);
  assert.match(route, /export_template_unavailable/);
  assert.doesNotMatch(route, /templateId && \(tplError/);
  // Modelo escolhido e inexistente continua 422 nomeado.
  assert.match(route, /if \(templateId && !tpl\)/);
  assert.match(route, /export_template_not_found/);
});

test("D1: regeração escopada só reentra decisionKeys confirmadas", () => {
  const nova = { ...base, decisionKey: "settlement:nova" };
  const antiga = { ...base, decisionKey: "settlement:antiga", alreadyExported: true };
  const outraAntiga = { ...base, decisionKey: "settlement:outra", alreadyExported: true };
  const items = [nova, antiga, outraAntiga];

  // Sem escopo: já exportadas ficam fora.
  assert.deepEqual(
    classifyReturnItems(items).valid.map((item) => item.decisionKey),
    ["settlement:nova"]);
  // Escopo com uma chave: só ela reentra, a outra continua fora.
  const scoped = classifyReturnItems(items, {
    includeAlreadyExportedKeys: new Set(["settlement:antiga"]),
  });
  assert.deepEqual(scoped.valid.map((item) => item.decisionKey).sort(),
    ["settlement:antiga", "settlement:nova"]);
  assert.deepEqual(scoped.excludedAlreadyExported.map((item) => item.decisionKey),
    ["settlement:outra"]);
  const preview = buildReturnPreview(items, {
    includeAlreadyExportedKeys: ["settlement:antiga", "settlement:outra"],
  });
  assert.equal(preview.sides.receivable.rows, 3);
  assert.equal(preview.sides.receivable.excludedAlreadyExported, 0);

  // Fingerprint do escopo muda com lote ou modelo: confirmação velha não
  // valida lote novo.
  const fp = exportFingerprint("receivable", "omie:receivable",
    ["settlement:antiga", "settlement:nova"]);
  assert.notEqual(fp, exportFingerprint("receivable", "omie:receivable",
    ["settlement:antiga", "settlement:nova", "settlement:outra"]));
  assert.notEqual(fp, exportFingerprint("receivable", "template:x:v2",
    ["settlement:antiga", "settlement:nova"]));
});

test("D1: rota valida escopo e painel reenvia decisionKeys/fingerprint do 409", () => {
  const route = readFileSync("app/api/omie/return-spreadsheet/route.ts", "utf8");
  assert.match(route, /regenerateScope/);
  assert.match(route, /scopedRegenerate/);
  assert.match(route, /p_allow_regenerate: scopedRegenerate/);
  assert.doesNotMatch(route, /includeAlreadyExported: confirmRegenerate/);
  assert.doesNotMatch(route, /p_allow_regenerate: confirmRegenerate/);
  const panel = readFileSync(
    "app/components/finance/return-spreadsheet-panel.tsx", "utf8");
  assert.match(panel, /regenerateDecisionKeys: payload\.regenerateScope\.decisionKeys/);
  assert.match(panel, /regenerateFingerprint: payload\.regenerateScope\.fingerprint/);
});
