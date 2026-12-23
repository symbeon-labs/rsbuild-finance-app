import test from "node:test"; import assert from "node:assert/strict";
import { routeStatementToFolder } from "../lib/import-guard";
const preview:any={bankName:"Itaú Unibanco",competence:"2026-11",count:1,totalIn:0,totalOut:0,net:0,identities:[]};
test("routes to mapped bank folder",()=>{assert.deepEqual(routeStatementToFolder(preview,["Itaú","Safra"]),{ok:true,bank:"Itaú",month:"2026-11"})});
test("unmapped bank signals, no invented folder",()=>{const r=routeStatementToFolder(preview,["Safra"]);assert.equal(r.ok,false);assert.match(r.error!,/não mapeado/)});

import { canonicalBankFolder, documentBankFolder } from "../lib/document-bank-folder";
import { bankMatchesFolder } from "../lib/import-guard";

test("PDF do BNB não cai na pasta Inter por substring", () => {
  assert.equal(canonicalBankFolder("extrato_interno_bnb.pdf"), "BNB");
  assert.equal(documentBankFolder("extrato_interno_bnb.pdf", ["BNB", "Inter"]), "BNB");
  assert.equal(canonicalBankFolder("BNB_extrato_077123.pdf"), "BNB");
  assert.equal(canonicalBankFolder("banco_inter_extrato.pdf"), "Inter");
  assert.equal(canonicalBankFolder("conta_147042_extrato.pdf"), "conta_147042_extrato.pdf");
});

test("roteamento aceita código do banco sem nome", () => {
  assert.equal(bankMatchesFolder("0004", "BNB"), true);
  assert.equal(bankMatchesFolder("0341", "Itaú"), true);
  assert.equal(bankMatchesFolder("Banco do Nordeste (BNB)", "Inter"), false);
  const routed = routeStatementToFolder(
    { bankName: "Banco não identificado", bankCode: "0004", competence: "2026-11", count: 1, totalIn: 0, totalOut: 0, net: 0, identities: [] } as any,
    ["Inter", "BNB"]
  );
  assert.deepEqual(routed, { ok: true, bank: "BNB", month: "2026-11" });
});

import { ensureMonthFolder, visibleDocumentMonths, statementCompetence } from "../lib/document-month-folder";
import { inspectStatement } from "../lib/import-guard";

test("extrato de mês sem pasta cria a pasta do mês ao arquivar", () => {
  const next = ensureMonthFolder({ extraFolders: ["2026-11"], deletedFolders: [] }, "2026-12");
  assert.equal(next.created, true);
  assert.deepEqual(visibleDocumentMonths(["2026-11-01"], next), ["2026-12", "2026-11"]);
  // Depois de arquivado, a competência do documento sustenta a pasta sozinha.
  assert.deepEqual(visibleDocumentMonths(["2026-12-01", "2026-11-01"], { extraFolders: [], deletedFolders: [] }), ["2026-12", "2026-11"]);
});

test("mês apagado antes volta quando extrato novo dele é arquivado", () => {
  const next = ensureMonthFolder({ extraFolders: [], deletedFolders: ["2026-12"] }, "2026-12");
  assert.deepEqual(next.deletedFolders, []);
  assert.deepEqual(visibleDocumentMonths(["2026-12-01"], next), ["2026-12"]);
});

test("competência é o mês com mais movimentos, não o primeiro lançamento", () => {
  assert.equal(statementCompetence(["2026-11-30", "2026-12-01", "2026-12-02"]), "2026-12");
  const ofx = ["OFXHEADER:100", "<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><BANKID>0341<ACCTID>7421996567</BANKACCTFROM><BANKTRANLIST>",
    "<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261130<TRNAMT>-10.00<FITID>a1</STMTTRN>",
    "<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261201<TRNAMT>20.00<FITID>a2</STMTTRN>",
    "<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261202<TRNAMT>30.00<FITID>a3</STMTTRN>",
    "</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>"].join("\n");
  assert.equal(inspectStatement("itau.ofx", ofx).competence, "2026-12");
});
