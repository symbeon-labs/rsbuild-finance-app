import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { groupCycleDocuments } from "../lib/cycle-document-folders";
import {
  classifyReturnItems,
  fillReturnTemplate,
  readZipEntries,
  type ReturnDecisionItem,
} from "../lib/omie/return-spreadsheet";
import { loadReturnTemplate } from "../lib/omie/templates";

const doc = (id: string, name: string, sha: string, bank: string | null) => ({
  id,
  original_filename: name,
  financial_competence: "2026-11-01",
  financial_document_role: "bank_statement",
  uploaded_at: "2026-12-29T12:00:00Z",
  file_sha256: sha,
  bank_folder: bank,
});

test("documentos do fechamento: novembro em pastas mês → banco, conta distingue homônimo", () => {
  const documents = [
    doc("1", "Safra PJ - Extrato de Movimentação (3).ofx", "sha-safra-1", "Safra"),
    doc("2", "Safra PJ - Extrato de Movimentação (3).ofx", "sha-safra-2", "Safra"),
    doc("3", "Safra PJ - Extrato de Movimentação (3).ofx", "sha-safra-3", "Safra"),
    doc("4", "ITAU Extrato_7421_996567_01-12-2026.ofx", "sha-itau-1", "Itaú"),
    doc("5", "ITAU Extrato_7421_994257_02-12-2026.ofx", "sha-itau-2", "Itaú"),
    doc("6", "ITAU Extrato_7421_992053_02-12-2026.ofx", "sha-itau-3", "Itaú"),
    doc("7", "ITAU Extrato_7421_303418_02-12-2026.ofx", "sha-itau-4", "Itaú"),
    doc("8", "bradesco.ofx", "sha-bradesco", "Bradesco"),
    // Cópia idêntica do mesmo OFX: recolhida, nunca segunda linha.
    doc("9", "ITAU Extrato_7421_303418_02-12-2026.ofx", "sha-itau-4", "Itaú"),
    // Sem banco mapeado: sinalizado, sem pasta inventada.
    doc("10", "extrato-sem-banco.ofx", "sha-x", null),
  ];
  const statements = documents.slice(0, 8).map((d, i) => ({
    bankFolder: d.bank_folder,
    accountName: `conta-${i + 1}`,
    fileSha256: d.file_sha256,
    hasOriginalFile: true,
    movements: 10 + i,
    competence: "2026-11",
  }));
  const [november] = groupCycleDocuments(documents, statements);
  assert.equal(november.month, "2026-11");
  assert.equal(november.total, 9);
  const byBank = Object.fromEntries(november.banks.map((b) => [b.bank, b]));
  assert.equal(byBank["Safra"].entries.length, 3);
  assert.deepEqual(
    byBank["Safra"].entries.map((e) => e.accountName),
    ["conta-1", "conta-2", "conta-3"]);
  assert.equal(byBank["Itaú"].entries.length, 4);
  assert.equal(byBank["Bradesco"].entries.length, 1);
  assert.equal(byBank["Banco não mapeado"].mapped, false);
  assert.equal(byBank["Banco não mapeado"].entries[0].alreadyImported, false);
  const itau4 = byBank["Itaú"].entries.find((e) => e.accountName === "conta-7");
  assert.equal(itau4?.alreadyImported, true);
  assert.equal(itau4?.importedMovements, 16);
  assert.equal(itau4?.duplicates, 1);
});

const baixa = (patch: Partial<ReturnDecisionItem>): ReturnDecisionItem => ({
  decisionKey: "settlement:1",
  side: "receivable",
  kind: "baixa",
  counterpartyName: "Cliente Receber LTDA",
  counterpartyDoc: null,
  category: "Clientes - Revenda",
  bankAccount: "Safra · 588764-1",
  amountMinor: 10000,
  issueDate: "2026-11-03",
  registrationDate: "2026-11-03",
  dueDate: "2026-11-10",
  forecastDate: null,
  settlementDate: "2026-11-10",
  settlementAmountMinor: 10000,
  interestMinor: null,
  fineMinor: null,
  discountMinor: null,
  reconciliationDate: "2026-12-29",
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
  ...patch,
});

function sheetText(file: Buffer): string {
  return readZipEntries(file)
    .filter((entry) => entry.name.startsWith("xl/worksheets/"))
    .map((entry) => entry.data.toString("utf8"))
    .join("\n");
}

test("exportação gera dois arquivos separados: pagar só pagar, receber só receber", () => {
  const items = [
    baixa({ decisionKey: "settlement:r1" }),
    baixa({
      decisionKey: "allocation:p1",
      side: "payable",
      counterpartyName: "Fornecedor Pagar SA",
      documentNumber: "0002",
    }),
    // Conferência de já liquidado e baixa já exportada nunca viram linha.
    baixa({ decisionKey: "decision:c1", kind: "conferencia", counterpartyName: "Conferencia Fora" }),
    baixa({ decisionKey: "settlement:old", alreadyExported: true, counterpartyName: "Ja Exportada Fora" }),
    baixa({
      decisionKey: "allocation:p2",
      side: "payable",
      counterpartyName: "Liquidado Fora",
      titleOmieStatus: "liquidado",
    }),
  ];
  const classified = classifyReturnItems(items);
  assert.equal(classified.valid.length, 2);
  assert.equal(classified.excludedConferences.length, 1);
  assert.equal(classified.excludedAlreadyExported.length, 1);
  assert.equal(classified.exceptions.length, 1);

  const receivableFile = fillReturnTemplate(
    loadReturnTemplate("receivable"),
    classified.valid.filter((item) => item.side === "receivable"));
  const payableFile = fillReturnTemplate(
    loadReturnTemplate("payable"),
    classified.valid.filter((item) => item.side === "payable"));

  const receivableText = sheetText(receivableFile);
  assert.match(receivableText, /Cliente Receber LTDA/);
  assert.doesNotMatch(receivableText, /Fornecedor Pagar SA|Conferencia Fora|Ja Exportada Fora/);
  const payableText = sheetText(payableFile);
  assert.match(payableText, /Fornecedor Pagar SA/);
  assert.doesNotMatch(payableText, /Cliente Receber LTDA|Liquidado Fora/);
});

test("painel: modelo por lado, prévia ao abrir e atualizada após gerar", () => {
  const panel = readFileSync(
    "app/components/finance/return-spreadsheet-panel.tsx", "utf8");
  assert.match(panel, /selectedTemplates\[side\]/);
  assert.match(panel, /t\.is_active && t\.side === side/);
  assert.doesNotMatch(panel, /const \[selectedTemplate,/);
  assert.match(panel, /Conferir baixas: separar Pagar e Receber/);
  assert.match(panel, /planilha separada/);
  assert.match(panel, /marcadas como exportadas e saem da próxima prévia/);
  assert.match(panel, /mode: "preview"/);
});

test("fechamento: pastas mês → banco e OFX já importado sem Processar", () => {
  const view = readFileSync("app/components/finance/ciclo-mensal-view.tsx", "utf8");
  assert.match(view, /groupCycleDocuments\(visibleDocuments, importedStatements\)/);
  assert.match(view, /pastas mês → banco/);
  assert.match(view, /Já importado/);
  assert.match(view, /sem reprocessar/);
  assert.match(view, /disabled=\{processingId === document\.id \|\| archived\}/);
  const route = readFileSync("app/api/data-intake/route.ts", "utf8");
  assert.match(route, /bank_folder, bank_account_id, bank_mapping_status/);
});

test("fechamento: OFX sem banco/conta mapeada não processa (botão e servidor)", () => {
  // Retidos parciais duplicados do QA: sem lote, sem banco/conta mapeada.
  const retained = {
    ...doc("r1", "Safra PJ - Extrato de Movimentação (3).ofx", "sha-retido-safra", null),
    bank_account_id: null, bank_mapping_status: "unmapped" as const,
  };
  const retainedItau = {
    ...doc("r2", "ITAU Extrato_7421_996567_17-11-2026.ofx", "sha-retido-itau", null),
    bank_account_id: null, bank_mapping_status: null,
  };
  const mapped = {
    ...doc("m1", "safra.ofx", "sha-mapeado", "Safra"),
    bank_account_id: "conta-1", bank_mapping_status: "mapped" as const,
  };
  const [november] = groupCycleDocuments([retained, retainedItau, mapped], []);
  const entries = november.banks.flatMap((b) => b.entries);
  assert.equal(entries.find((e) => e.document.id === "r1")?.unmappedAccount, true);
  assert.equal(entries.find((e) => e.document.id === "r2")?.unmappedAccount, true);
  assert.equal(entries.find((e) => e.document.id === "m1")?.unmappedAccount, false);

  const view = readFileSync("app/components/finance/ciclo-mensal-view.tsx", "utf8");
  assert.match(view, /entry\.alreadyImported \|\| entry\.unmappedAccount/);
  assert.match(view, /"Cadastre a conta"/);
  assert.match(view, /cadastre a conta deste banco no workspace para processar/);
  assert.match(view, /purpose=process/);

  const download = readFileSync(
    "app/api/data-intake/[documentId]/download/route.ts", "utf8");
  assert.match(download, /purpose"\) === "process"/);
  assert.match(download, /bank_account_unmapped/);
  assert.match(download, /status: 422/);
});
