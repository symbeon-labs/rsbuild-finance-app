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
