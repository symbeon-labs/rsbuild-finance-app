import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  isPdfContent,
  validateImportContent,
  validateImportFile
} from "../lib/import-validation";
import { validateDataIntakeFile } from "../lib/data-intake-validation";
import { guardStatementImport, inspectStatement, routeStatementToFolder } from "../lib/import-guard";
import { decodeImportText, parseCsv, parseOfx } from "../lib/finance";

// P-06 (homologação): PDF de extrato (ex.: BNB) não entra como OFX nem
// quebra a tela — recusa orientada ou tratamento próprio, nada importado
// pela metade. PDF sintético, sem dado real.
const pdfBytes = new Uint8Array([
  ...new TextEncoder().encode(
    "%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n" +
    "4 0 obj<</Length 90>>stream\nBT (Extrato BNB) Tj (01/12/2026 PIX 1.500,00) Tj ET\nendstream endobj\n%%EOF"
  ),
  0x00, 0x01, 0xff, 0xfe
]);
const ofxBytes = new TextEncoder().encode(
  "OFXHEADER:100\nDATA:OFXSGML\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>" +
  "<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261201<TRNAMT>1500.00<FITID>A1</STMTTRN>" +
  "</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>"
);
const csvBytes = new TextEncoder().encode("data;descricao;valor\n01/12/2026;PIX;1.500,00\n");

test("P-06: PDF com extensão .pdf é recusado na importação com orientação de exportar OFX", () => {
  const error = validateImportFile({ name: "extrato-bnb.pdf", size: pdfBytes.length });
  assert.match(error ?? "", /PDF/);
  assert.match(error ?? "", /OFX/);
  assert.match(error ?? "", /não (gera|importa) movimentos|nada foi importado/i);
});

test("P-06: PDF renomeado para .ofx/.csv é recusado pelo conteúdo, antes do parser", () => {
  assert.equal(isPdfContent(pdfBytes), true);
  assert.equal(isPdfContent(ofxBytes), false);
  assert.equal(isPdfContent(csvBytes), false);
  for (const name of ["extrato-bnb.ofx", "extrato-bnb.csv"]) {
    // A extensão sozinha aprova; o conteúdo é que recusa.
    assert.equal(validateImportFile({ name, size: pdfBytes.length }), null);
    const error = validateImportContent({ name }, pdfBytes);
    assert.match(error ?? "", /PDF/, name);
    assert.match(error ?? "", /exporte o extrato em OFX/i, name);
    assert.match(error ?? "", /nada foi importado/i, name);
  }
  assert.equal(validateImportContent({ name: "extrato.ofx" }, ofxBytes), null);
  assert.equal(validateImportContent({ name: "extrato.csv" }, csvBytes), null);
});

test("P-06: PDF disfarçado não gera movimento nenhum nos parsers", () => {
  const text = decodeImportText(pdfBytes);
  assert.equal(parseOfx(text, "extrato-bnb.ofx").records.length, 0);
  assert.ok(parseOfx(text, "extrato-bnb.ofx").errors.length > 0);
  assert.equal(parseCsv(text, "extrato-bnb.csv").records.length, 0);
  assert.ok(parseCsv(text, "extrato-bnb.csv").errors.length > 0);
});

test("P-06: Documentos recusa PDF como OFX/CSV com orientação, e aceita PDF como documento", () => {
  for (const name of ["extrato-bnb.ofx", "extrato-bnb.csv"]) {
    const error = validateDataIntakeFile({ name, size: pdfBytes.length }, pdfBytes);
    assert.match(error ?? "", /PDF/, name);
    assert.match(error ?? "", /OFX/, name);
    assert.doesNotMatch(error ?? "", /bytes inválidos|codificação UTF-8/, name);
  }
  // Tratamento próprio: PDF de verdade arquiva como documento de apoio.
  assert.equal(validateDataIntakeFile({ name: "extrato-bnb.pdf", size: pdfBytes.length }, pdfBytes), null);
  assert.equal(validateDataIntakeFile({ name: "extrato.ofx", size: ofxBytes.length }, ofxBytes), null);
});

test("P-06: guarda de Documentos orienta PDF em vez de mandar cadastrar banco", () => {
  const text = decodeImportText(pdfBytes);
  const guard = guardStatementImport({
    fileName: "extrato-bnb.ofx", text, folderBank: "BNB", folderMonth: "2026-12"
  });
  assert.equal(guard.ok, false);
  assert.equal(guard.preview.count, 0);
  assert.match(guard.errors.join(" "), /PDF/);
  assert.match(guard.errors.join(" "), /OFX/);
  assert.doesNotMatch(guard.errors.join(" "), /Banco divergente|não mapeado|Cadastre/);
  const route = routeStatementToFolder(inspectStatement("extrato-bnb.ofx", text), ["BNB", "Itaú"]);
  assert.equal(route.ok, false);
  assert.match(route.error ?? "", /Nenhum movimento reconhecido/);
  assert.doesNotMatch(route.error ?? "", /não mapeado|Cadastre/);
});

test("P-06: recusa está ligada na rota de importação e nas telas de OFX", () => {
  const route = readFileSync("app/api/imports/route.ts", "utf8");
  assert.match(route, /validateImportContent\(file, bytes\)/);
  const intake = readFileSync("app/components/finance/data-intake-panel.tsx", "utf8");
  assert.match(intake, /validateImportContent\(file, bytes\)/);
  // PDF arquivado avisa que não importa movimentos.
  assert.match(intake, /PDF arquivado como documento de apoio[^"]*não importa movimentos/);
  const workspace = readFileSync("app/workspaces/operational/use-operational-workspace.ts", "utf8");
  assert.match(workspace, /validateImportContent\(file, bytes\)/);
});
