import assert from "node:assert/strict";
import test from "node:test";
import {
  detectExportTemplate, exportFingerprint, fillExportTemplate,
  proposeField, validateMapping,
} from "../lib/export-template";
import { loadReturnTemplate } from "../lib/omie/templates";
import type { ReturnDecisionItem } from "../lib/omie/return-spreadsheet";

const item: ReturnDecisionItem = {
  decisionKey: "settlement:1", side: "receivable", kind: "baixa",
  counterpartyName: "Cliente Exemplo LTDA", counterpartyDoc: null,
  category: "Clientes", bankAccount: "Safra · 1234", amountMinor: 10000,
  issueDate: "2026-12-01", registrationDate: "2026-12-01",
  dueDate: "2026-12-10", forecastDate: null, settlementDate: "2026-12-10",
  settlementAmountMinor: 10000, interestMinor: null, fineMinor: null,
  discountMinor: null, reconciliationDate: "2026-12-23", observation: null,
  documentType: null, documentNumber: "123", installmentNumber: 1,
  installmentCount: 1, integrationCode: "ABC",
};

test("detecta cabeçalho e obrigatórios do modelo e propõe mapeamento", () => {
  const detected = detectExportTemplate(loadReturnTemplate("receivable"));
  assert.equal(detected.headerRow, 5);
  assert.ok(detected.columns.length >= 30);
  const byField = new Map(detected.columns.map((c) => [c.field, c]));
  assert.equal(byField.get("counterpartyName")?.required, true);
  assert.ok(byField.has("amount"));
  assert.ok(byField.has("registrationDate"));
  assert.ok(byField.has("dueDate"));
});

test("sinônimos de outro ERP mapeiam para o registro", () => {
  assert.equal(proposeField("Favorecido *"), "counterpartyName");
  assert.equal(proposeField("Valor do Título"), "amount");
  assert.equal(proposeField("Vencimento"), "dueDate");
  assert.equal(proposeField("Histórico"), "observation");
  assert.equal(proposeField("Coluna estranha xyz"), null);
});

test("mapeamento inválido é nomeado: obrigatório sem campo e campo repetido", () => {
  const detected = detectExportTemplate(loadReturnTemplate("receivable"));
  const required = detected.columns.find((c) => c.required)!;
  const invalid = validateMapping(detected.columns, { [required.letter]: null });
  assert.ok(invalid.errors.some((e) => e.includes("obrigatória")));
  const [a, b] = detected.columns;
  const repeated = validateMapping(detected.columns,
    { [a.letter]: "amount", [b.letter]: "amount" });
  assert.ok(repeated.errors.some((e) => e.includes("mais de uma coluna")));
});

test("preenche modelo da empresa preservando o arquivo e sem duplicar impressão", () => {
  const template = loadReturnTemplate("receivable");
  const detected = detectExportTemplate(template);
  const filled = fillExportTemplate(template, detected, [item]);
  assert.ok(filled.length > 1000);
  const again = detectExportTemplate(filled);
  assert.equal(again.headerRow, 5);
  const fp1 = exportFingerprint("receivable", "template:x:v1", ["b", "a"]);
  const fp2 = exportFingerprint("receivable", "template:x:v1", ["a", "b"]);
  const fp3 = exportFingerprint("receivable", "template:x:v2", ["a", "b"]);
  assert.equal(fp1, fp2);
  assert.notEqual(fp1, fp3);
});
