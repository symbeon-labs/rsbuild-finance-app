import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { canonicalKnownBankFolder } from "../lib/document-bank-folder";
import { buildImportedStatements } from "../lib/imported-statements";
import { captureCoverage, captureSignals, enrichmentGate } from "../lib/omie/capture-filters";
import { mapOmieTitle } from "../lib/omie/title-sync";
import {
  isCounterpartyPlaceholder,
  omieMinorOrNull,
  omieNumberOrNull,
  sanitizeTitleQuality
} from "../lib/omie/title-quality";
import { conversationNumbersMatchFacts } from "../lib/rubi-execution/mother-conversation";
import { providerFromProcess } from "../lib/rubi-execution/engine";
import {
  parseReconciliationConfigUpdate,
  resolveServerReconciliationConfig
} from "../lib/reconciliation-config-server";
import { inspectOfx } from "../lib/rubi-whatsapp";

// Lote 5/5 da auditoria 2026-12-28 — documentos/qualidade/isolamento.

test("pasta só de banco conhecido: texto livre e nome de arquivo não viram pasta", () => {
  assert.equal(canonicalKnownBankFolder("Banco Safra"), "Safra");
  assert.equal(canonicalKnownBankFolder("422"), "Safra");
  assert.equal(canonicalKnownBankFolder("Conta principal"), null);
  assert.equal(canonicalKnownBankFolder(""), null);
  assert.equal(canonicalKnownBankFolder(null), null);
});

test("extrato sem conta mapeada é sinalizado, sem pasta Outros fantasma", () => {
  const statements = buildImportedStatements({
    movements: [
      { import_batch_id: "b1", account_id: null, transaction_date: "2026-11-10" },
      { import_batch_id: "b2", account_id: "a-x", transaction_date: "2026-11-11" },
      { import_batch_id: "b3", account_id: "a-safra", transaction_date: "2026-11-12" },
      { import_batch_id: "b3", account_id: "a-safra", transaction_date: "2026-12-01" }
    ],
    accounts: [
      { id: "a-x", name: "Conta principal", institution: "Instituição XPTO", bank_code: null },
      { id: "a-safra", name: "Safra PJ", institution: "Banco Safra", bank_code: "422" }
    ],
    batches: [
      { id: "b1", original_filename: "ITAU_extrato.ofx", file_sha256: null },
      { id: "b2", original_filename: "extrato.ofx", file_sha256: null },
      { id: "b3", original_filename: "extrato.ofx", file_sha256: "sha-b3" }
    ],
    archivedFileSha256: []
  });
  const unmapped = statements.filter((st) => st.bankMappingStatus === "unmapped");
  assert.equal(unmapped.length, 2);
  assert.ok(unmapped.every((st) => st.bankFolder === null));
  // Competência por movimento: b3 aparece em novembro e dezembro.
  const safra = statements.filter((st) => st.bankFolder === "Safra");
  assert.deepEqual(safra.map((st) => [st.competence, st.movements]), [["2026-11", 1], ["2026-12", 1]]);
});

test("painel Documentos: OFX only, leitura pelo banco persistido, localStorage por org", () => {
  const panel = readFileSync("app/components/finance/data-intake-panel.tsx", "utf8");
  assert.match(panel, /accept="\.ofx"/);
  assert.doesNotMatch(panel, /accept="[^"]*\.pdf/);
  assert.doesNotMatch(panel, /bankOf\(d\.original_filename\)/);
  assert.doesNotMatch(panel, /"Outros documentos"/);
  assert.match(panel, /bank_folder/);
  assert.match(panel, /rsbuild-deleted-folders:\$\{organizationId\}/);
  assert.match(panel, /rsbuild-folder-names:\$\{organizationId\}/);
  assert.doesNotMatch(panel, /useState<string>\("2026-11"\)/);
  const view = readFileSync("app/components/finance/conciliacao-view.tsx", "utf8");
  assert.match(view, /rsbuild-dismissed-transfers:\$\{props\.organizationId/);
  assert.doesNotMatch(view, /localStorage\.(getItem|setItem)\("rsbuild-dismissed-transfers"/);
});

test("servidor recusa extrato sem conta mapeada e NF/contrato como bank_statement", () => {
  const complete = readFileSync("app/api/data-intake/complete/route.ts", "utf8");
  assert.match(complete, /bank_account_unmapped/);
  assert.match(complete, /bank_statement_must_be_ofx/);
  assert.match(complete, /bank_mapping_status: bankMappingStatus/);
  const migration = readFileSync(
    "supabase/migrations/20270114000000_lote5_documentos_qualidade_isolamento.sql", "utf8");
  assert.match(migration, /financial_import_account_unmapped/);
  assert.doesNotMatch(migration, /insert into public\.financial_accounts/);
});

test("qualidade: placeholder/código cru/inventado não é nome/categoria final", () => {
  assert.equal(isCounterpartyPlaceholder("Omie 12345"), true);
  assert.equal(isCounterpartyPlaceholder("Cliente Real"), false);
  const sanitized = sanitizeTitleQuality({
    counterparty_name: "Omie 12345",
    counterparty_legal_name: null,
    category: "payable",
    bank_account: "1816838587"
  });
  assert.deepEqual(sanitized, {
    counterpartyName: null,
    category: null,
    bankAccount: null,
    issues: ["counterparty_name_unresolved", "category_unresolved", "bank_account_unresolved"]
  });
  const withLegal = sanitizeTitleQuality({
    counterparty_name: "Omie 12345",
    counterparty_legal_name: "Fornecedor Real LTDA",
    category: "Insumos",
    bank_account: "Safra · conta 1"
  });
  assert.equal(withLegal.counterpartyName, "Fornecedor Real LTDA");
  assert.equal(withLegal.category, "Insumos");
});

test("lixo numérico é null, nunca 0 afirmado", () => {
  assert.equal(omieNumberOrNull("abc"), null);
  assert.equal(omieNumberOrNull(""), null);
  assert.equal(omieNumberOrNull(null), null);
  assert.equal(omieNumberOrNull(Number.NaN), null);
  assert.equal(omieMinorOrNull("lixo"), null);
  assert.equal(omieMinorOrNull(10.5), 1050);
  assert.equal(omieNumberOrNull("1.234,56"), 1234.56);
});

test("cobertura real não tautológica e gate de enriquecimento mensurável", () => {
  const coverage = captureCoverage();
  assert.ok(coverage.mappedPercent < 100);
  assert.equal(coverage.mappedFields + coverage.gapFields, coverage.neededFields);

  const bad = mapOmieTitle("org-1", "payable", {
    codigo_lancamento_omie: 1,
    codigo_cliente_fornecedor: 999,
    data_vencimento: "31/12/2026",
    valor_documento: 100,
    status_titulo: "A VENCER",
    codigo_categoria: "2.01",
    id_conta_corrente: 12345
  }, new Map());
  assert.ok(bad);
  const gateBad = enrichmentGate([bad]);
  assert.equal(gateBad.passed, false);
  assert.ok(gateBad.failures.length >= 2);
  const signals = captureSignals([bad]);
  assert.ok(signals.find((s) => s.field === "category")?.warning);

  const good = mapOmieTitle("org-1", "payable", {
    codigo_lancamento_omie: 2,
    codigo_cliente_fornecedor: 888,
    data_vencimento: "31/12/2026",
    data_registro: "01/12/2026",
    valor_documento: 100,
    status_titulo: "A VENCER",
    codigo_categoria: "2.01",
    id_conta_corrente: 12345
  }, new Map([[888, "Fornecedor Real"]]), {
    categoryNames: new Map([["2.01", "Insumos"]]),
    accountNames: new Map([[12345, "Safra · conta 1"]])
  } as never);
  assert.ok(good);
  const gateGood = enrichmentGate([good]);
  assert.equal(gateGood.passed, true, gateGood.failures.join("; "));
  assert.equal(gateGood.counterpartyNamePercent, 100);
});

test("Rubi sem fallback de chave global env (fail-closed por tenant)", () => {
  assert.equal(providerFromProcess({ GROQ_API_KEY: "g" }), null);
  const store = readFileSync("lib/agent-api-credentials-store.ts", "utf8");
  assert.doesNotMatch(store, /process\.env/);
  const assist = readFileSync("app/api/rubi/assist/route.ts", "utf8");
  assert.doesNotMatch(assist, /resolveFreeLlmProvider\(process\.env\)/);
});

test("Conversa: número fora dos fatos reprova a redação", () => {
  const facts = { confianca_pct: 42, contagens: { proposals: { pending: 2 } } };
  assert.equal(conversationNumbersMatchFacts("Confiança de 42% e 2 propostas aguardando.", facts), true);
  assert.equal(conversationNumbersMatchFacts("Confiança de 87% e 2 propostas aguardando.", facts), false);
  assert.equal(conversationNumbersMatchFacts("Há 15 propostas aguardando decisão.", facts), false);
  assert.equal(conversationNumbersMatchFacts("Propostas aguardando a sua decisão.", facts), true);
});

test("config da régua no servidor sem quebrar a fachada congelada", () => {
  const resolved = resolveServerReconciliationConfig({ include_settled_titles: false });
  assert.equal(resolved.includeSettledTitles, false);
  assert.equal(resolved.windowDays, 14);
  assert.deepEqual(parseReconciliationConfigUpdate({ includeSettledTitles: true }),
    { ok: true, includeSettledTitles: true });
  assert.deepEqual(parseReconciliationConfigUpdate({ includeSettledTitles: true, windowDays: 60 }),
    { ok: false, error: "frozen_rule_field:windowDays" });
});

test("WhatsApp OFX: banco só do conteúdo, nome do arquivo não mapeia", () => {
  const ofx = new TextEncoder().encode(
    "OFXHEADER:100\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><BANKID>422</BANKID>" +
    "<ACCTID>123</ACCTID></BANKACCTFROM><BANKTRANLIST>" +
    "<STMTTRN><DTPOSTED>20261110</DTPOSTED><TRNAMT>-10.00</TRNAMT><FITID>1</FITID></STMTTRN>" +
    "</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>");
  const mapped = inspectOfx(ofx, "extrato.ofx", ["Safra"]);
  assert.equal(mapped.bankMapped, true);
  assert.equal(mapped.bankFolder, "Safra");
  const unmapped = inspectOfx(ofx, "ITAU_extrato.ofx", ["Itaú"]);
  assert.equal(unmapped.bankMapped, false);
  assert.equal(unmapped.bankFolder, null);
});
