import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildReturnPreview,
  classifyReturnItems,
  omieTitleStatusFromNotes,
  type ReturnDecisionItem,
} from "../lib/omie/return-spreadsheet";

const base: ReturnDecisionItem = {
  decisionKey: "settlement:1",
  side: "receivable",
  kind: "baixa",
  counterpartyName: "Cliente Exemplo LTDA",
  counterpartyDoc: "12.345.678/0001-90",
  category: "Clientes - Revenda de Mercadoria",
  bankAccount: "Safra · 1234",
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
  documentNumber: "00056107",
  installmentNumber: 1,
  installmentCount: 1,
  integrationCode: "9747415250",
  titleLinked: true,
  titleSourceSystem: "omie_api",
  titleStatus: "baixado",
  titleOmieStatus: "aberto",
};

test("lote1: retorno só de baixa executada em título aberto/parcial omie_api", () => {
  assert.equal(classifyReturnItems([base]).valid.length, 1);
  assert.equal(
    classifyReturnItems([{ ...base, titleOmieStatus: "parcial" }]).valid.length, 1);
  for (const item of [
    { ...base, titleOmieStatus: "liquidado" as const },
    { ...base, titleOmieStatus: "cancelado" as const },
    { ...base, titleOmieStatus: "desconhecido" as const },
    { ...base, titleSourceSystem: "manual" },
    { ...base, titleLinked: false },
  ]) {
    const classified = classifyReturnItems([item]);
    assert.equal(classified.valid.length, 0);
    assert.equal(classified.exceptions.length, 1);
    assert.ok(classified.exceptions[0].reason.length > 20);
  }
});

test("lote1: status Omie vem das notes da sincronização, não do status local", () => {
  assert.equal(omieTitleStatusFromNotes("Omie: A VENCER · previsão 01/01/2027"), "aberto");
  assert.equal(omieTitleStatusFromNotes("Omie: ATRASADO"), "aberto");
  assert.equal(omieTitleStatusFromNotes("Omie: PAGTO PARCIAL"), "parcial");
  assert.equal(omieTitleStatusFromNotes("Omie: RECEBIDO"), "liquidado");
  assert.equal(omieTitleStatusFromNotes("Omie: PAGO"), "liquidado");
  assert.equal(omieTitleStatusFromNotes("Omie: CANCELADO"), "cancelado");
  assert.equal(
    omieTitleStatusFromNotes("Fechado na sincronização Omie: não consta mais em aberto."),
    "liquidado");
  assert.equal(omieTitleStatusFromNotes(null), "desconhecido");
  assert.equal(omieTitleStatusFromNotes("observação qualquer"), "desconhecido");
});

test("lote1: conferência fora por status real; decisão sem baixa em aberto é exceção", () => {
  const conferencia = { ...base, decisionKey: "decision:9", kind: "conferencia" as const };
  const pendente = { ...base, decisionKey: "decision:10", kind: "pendente_baixa" as const };
  const preview = buildReturnPreview([conferencia, pendente]);
  assert.equal(preview.sides.receivable.rows, 0);
  assert.equal(preview.sides.receivable.excludedConferences, 1);
  assert.equal(preview.sides.receivable.exceptions.length, 1);
  assert.match(preview.sides.receivable.exceptions[0].reason, /sem baixa executada/);
});

test("lote1: anti-dupla geração — baixa antiga não reentra quando nova entra", () => {
  const antiga = { ...base, decisionKey: "settlement:antiga", alreadyExported: true };
  const nova = { ...base, decisionKey: "settlement:nova" };
  const preview = buildReturnPreview([antiga, nova]);
  assert.equal(preview.sides.receivable.rows, 1);
  assert.equal(preview.sides.receivable.excludedAlreadyExported, 1);
  const classified = classifyReturnItems([antiga, nova]);
  assert.deepEqual(classified.valid.map((item) => item.decisionKey), ["settlement:nova"]);
  // Regerar explícito inclui a antiga, nomeado pela opção.
  const regenerated = classifyReturnItems([antiga, nova], { includeAlreadyExported: true });
  assert.equal(regenerated.valid.length, 2);
  assert.equal(buildReturnPreview([antiga]).sides.receivable.rows, 0);
});

test("lote1: CSV legado aposentado na rota e na tela", () => {
  const route = readFileSync("app/api/omie/settlement-csv/route.ts", "utf8");
  assert.match(route, /settlement_csv_retired/);
  assert.match(route, /status: 410/);
  assert.doesNotMatch(route, /buildSettlementItems|generateOmieBatchSettlementCsv/);
  const workspace = readFileSync(
    "app/workspaces/operational/use-operational-workspace.ts", "utf8");
  assert.doesNotMatch(workspace, /generateOmieBatchSettlementCsv\(settlements\)/);
  assert.match(workspace, /CSV de prontos aposentado/);
});

test("lote1: registro da geração é fail-closed e reivindica por decisão", () => {
  const route = readFileSync("app/api/omie/return-spreadsheet/route.ts", "utf8");
  assert.match(route, /organization_exported_decisions/);
  assert.match(route, /claim_omie_return_generation/);
  assert.match(route, /return_spreadsheet_export_mark_unavailable/);
  assert.doesNotMatch(route, /tabela ausente não/);
  const migration = readFileSync(
    "supabase/migrations/20270115000000_lote1_dupla_baixa_reuso.sql", "utf8");
  assert.match(migration, /create table if not exists public\.organization_exported_decisions/);
  assert.match(migration, /export_already_generated/);
});

test("lote1: guardas de conferência/baixa vivem no servidor (RPC)", () => {
  const migration = readFileSync(
    "supabase/migrations/20270115000000_lote1_dupla_baixa_reuso.sql", "utf8");
  for (const guard of [
    "conference_requires_settled_title",
    "conference_requires_exact_amount",
    "aggregate_movement_requires_set",
    "title_already_conferenced",
    "title_has_active_settlement",
    "idempotency_key_conflict",
    "evidence_title_ids",
  ]) {
    assert.ok(migration.includes(guard), `migration sem guarda ${guard}`);
  }
  // Idempotência só ativa: índices parciais e consultas com reversed_at.
  assert.match(migration, /status = 'confirmed' and reversed_at is null/);
  assert.match(migration, /status in \('confirmada', 'exportada'\) and reversed_at is null/);
});
