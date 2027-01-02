import assert from "node:assert/strict";
import test from "node:test";
import {
  ERP_ADAPTER_CONTRACT_VERSION,
  checkCanonicalTitle,
  checkErpAdapterDeclaration,
  isReturnEligible,
  type CanonicalTitle,
  type ErpAdapterDeclaration,
} from "../lib/erp/contract";
import { OMIE_ERP_ADAPTER } from "../lib/erp/omie-adapter";
import { ERP_ADAPTERS, assertErpRegistryConforms, findErpAdapter } from "../lib/erp/registry";

test("registro de adaptadores está conforme o contrato vigente", () => {
  assert.doesNotThrow(() => assertErpRegistryConforms());
  assert.equal(findErpAdapter("omie")?.sourceSystem, "omie_api");
  assert.equal(findErpAdapter("inexistente"), null);
});

test("Omie declara versão vigente, capacidades reais e lacunas nomeadas", () => {
  assert.equal(OMIE_ERP_ADAPTER.contractVersion, ERP_ADAPTER_CONTRACT_VERSION);
  assert.ok(OMIE_ERP_ADAPTER.capabilities.includes("titles.open.read"));
  assert.ok(OMIE_ERP_ADAPTER.capabilities.includes("return.spreadsheet.generate"));
  for (const gap of OMIE_ERP_ADAPTER.gaps) {
    assert.ok(gap.reason.trim().length > 0, `lacuna ${gap.capability} sem motivo`);
  }
  // Webhook não provado não pode ser declarado como capacidade.
  assert.ok(!OMIE_ERP_ADAPTER.capabilities.includes("change.webhook"));
  assert.equal(OMIE_ERP_ADAPTER.sync.readOnly, true);
  assert.equal(OMIE_ERP_ADAPTER.returnRules.importedBy, "operator");
});

test("adaptador de versão antiga falha na conformidade, nunca em silêncio", () => {
  const stale: ErpAdapterDeclaration = {
    ...OMIE_ERP_ADAPTER,
    adapterId: "erp-antigo",
    contractVersion: "0.9.0",
  };
  const codes = checkErpAdapterDeclaration(stale).map((issue) => issue.code);
  assert.ok(codes.includes("contract_version_mismatch"));
});

test("lacuna ausente contradizendo capacidade é reprovada", () => {
  const contradictory: ErpAdapterDeclaration = {
    ...OMIE_ERP_ADAPTER,
    gaps: [
      { capability: "titles.open.read", state: "absent", reason: "não lê" },
    ],
  };
  const codes = checkErpAdapterDeclaration(contradictory).map((issue) => issue.code);
  assert.ok(codes.includes("gap_contradicts_capability"));
});

test("título canônico liquidado com saldo é reprovado", () => {
  const title: CanonicalTitle = {
    side: "receivable",
    sourceReference: "123",
    documentNumber: "00055905",
    counterparty: { displayName: "ACAILANDIA", legalName: null, document: null },
    category: null,
    dueDate: "2026-11-30",
    amountMinor: 55591,
    balanceMinor: 55591,
    status: "settled",
    installment: null,
  };
  const codes = checkCanonicalTitle(title).map((issue) => issue.code);
  assert.ok(codes.includes("settled_title_with_balance"));
  assert.deepEqual(checkCanonicalTitle({ ...title, balanceMinor: 0 }), []);
});

test("retorno só aceita baixa executada em título aberto não exportada", () => {
  assert.equal(
    isReturnEligible({
      decisionKind: "settlement",
      titleWasOpen: true,
      executed: true,
      alreadyExported: false,
    }),
    true
  );
  // Conferência nunca vira linha de retorno.
  assert.equal(
    isReturnEligible({
      decisionKind: "conference",
      titleWasOpen: false,
      executed: true,
      alreadyExported: false,
    }),
    false
  );
  // Anti-reemissão: já exportada não reexporta.
  assert.equal(
    isReturnEligible({
      decisionKind: "settlement",
      titleWasOpen: true,
      executed: true,
      alreadyExported: true,
    }),
    false
  );
  assert.equal(ERP_ADAPTERS.length, 1);
});
