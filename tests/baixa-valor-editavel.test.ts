import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { FinancialRecord } from "../lib/finance.js";
import type { ReceivableTitle } from "../lib/reconciliation.js";
import {
  buildBankAllocationRequest,
  evaluateSettlementAmount,
  formatMinorInput,
  parseSettlementAmountInput
} from "../lib/title-settlement.js";
import { matchMemory } from "../lib/match-memory.js";

const TITLE_UUID = "11111111-1111-4111-8111-111111111111";
const MOVE_UUID = "22222222-2222-4222-8222-222222222222";

function makeTitle(overrides: Partial<ReceivableTitle> = {}): ReceivableTitle {
  return {
    id: TITLE_UUID, documentNumber: "NF-100", customerName: "Cliente Teste Ltda",
    amount: 1000, balance: 1000, dueDate: "2026-11-20",
    category: "receivable", status: "pendente", ...overrides
  };
}
function makeRecord(overrides: Partial<FinancialRecord> = {}): FinancialRecord {
  return {
    id: MOVE_UUID, date: "2026-11-20", description: "PIX RECEBIDO CLIENTE TESTE",
    amount: 1000, direction: "entrada", category: "Recebimento",
    source: "Itaú 0341", status: "pendente", ...overrides
  };
}

test("parseSettlementAmountInput lê pt-BR e rejeita lixo", () => {
  assert.equal(parseSettlementAmountInput("1.234,56"), 123456);
  assert.equal(parseSettlementAmountInput("1234,5"), 123450);
  assert.equal(parseSettlementAmountInput("1234.56"), 123456);
  assert.equal(parseSettlementAmountInput("R$ 488,46"), 48846);
  assert.equal(parseSettlementAmountInput(""), null);
  assert.equal(parseSettlementAmountInput("abc"), null);
  assert.equal(parseSettlementAmountInput("0,00"), null);
  assert.equal(parseSettlementAmountInput("-10,00"), null);
  assert.equal(parseSettlementAmountInput("10,999"), null);
  assert.equal(formatMinorInput(48846), "488,46");
});

test("valor editável: dentro do saldo e do movimento; parcial é exceção", () => {
  const exact = evaluateSettlementAmount({ amountMinor: 100000, balanceMinor: 100000, movementMinor: 100000 });
  assert.deepEqual(
    { ok: exact.ok, exception: exact.exception, remT: exact.remainingTitleMinor, remM: exact.remainingMovementMinor },
    { ok: true, exception: false, remT: 0, remM: 0 }
  );
  // Editado para menos que saldo e movimento.
  const edited = evaluateSettlementAmount({ amountMinor: 40000, balanceMinor: 100000, movementMinor: 100000 });
  assert.equal(edited.ok, true);
  assert.equal(edited.exception, true);
  assert.equal(edited.remainingTitleMinor, 60000);
  assert.equal(edited.remainingMovementMinor, 60000);
  // Parcial natural: movimento menor que o saldo, sem edição.
  const natural = evaluateSettlementAmount({ amountMinor: 60000, balanceMinor: 100000, movementMinor: 60000 });
  assert.equal(natural.ok, true);
  assert.equal(natural.exception, true);
  assert.equal(natural.remainingMovementMinor, 0);
  // Fora dos tetos / inválido: bloqueia.
  assert.equal(evaluateSettlementAmount({ amountMinor: 100001, balanceMinor: 100000, movementMinor: 200000 }).ok, false);
  assert.equal(evaluateSettlementAmount({ amountMinor: 100001, balanceMinor: 200000, movementMinor: 100000 }).ok, false);
  assert.equal(evaluateSettlementAmount({ amountMinor: null, balanceMinor: 100000, movementMinor: 100000 }).ok, false);
  assert.equal(evaluateSettlementAmount({ amountMinor: 0, balanceMinor: 100000, movementMinor: 100000 }).ok, false);
});

test("buildBankAllocationRequest: editado leva amountMinor+justificativa e chave própria", () => {
  const title = makeTitle();
  const record = makeRecord();
  const edited = buildBankAllocationRequest(title, record, {
    amountMinor: 40000,
    justification: "Cliente pagou parcial, restante na próxima semana."
  });
  assert.equal(edited.amountMinor, 40000);
  assert.equal(edited.status, "partial");
  assert.equal(edited.idempotencyKey, `ui-settle:${TITLE_UUID}:${MOVE_UUID}:40000`);
  assert.match(edited.justification ?? "", /parcial/);

  // Integral: sem amountMinor (servidor aloca o disponível) e chave histórica.
  const full = buildBankAllocationRequest(title, record, {
    amountMinor: 100000,
    justification: matchMemory(record, title)
  });
  assert.equal("amountMinor" in full, false);
  assert.equal(full.status, "exact");
  assert.equal(full.idempotencyKey, `ui-settle:${TITLE_UUID}:${MOVE_UUID}`);
  assert.match(full.justification ?? "", /valor exato/);
});

test("memória automática do exato e divergente do parcial", () => {
  assert.match(matchMemory(makeRecord(), makeTitle()), /valor exato/);
  assert.match(matchMemory(makeRecord({ amount: 600 }), makeTitle()), /valor divergente/);
});

test("rota persiste justificativa, exige texto e falha fechado sem migration", () => {
  const root = process.cwd();
  const route = fs.readFileSync(
    path.join(root, "app/api/reconciliation/bank-suggestions/confirm/route.ts"), "utf8");
  assert.match(route, /justification_required/);
  assert.match(route, /justification\.length < 10/);
  assert.match(route, /`Justificativa: \$\{justification/);
  assert.match(route, /p_amount_minor: amountMinor/);
  assert.match(route, /editable_amount_migration_pending/);
  // Auditoria carrega a decisão (valor + justificativa).
  assert.match(route, /amountMinor, justification, result: data/);
});

test("migration do valor editável valida tetos na transação", () => {
  const root = process.cwd();
  const sql = fs.readFileSync(
    path.join(root, "supabase/migrations/20261226000000_baixa_valor_editavel.sql"), "utf8");
  assert.match(sql, /p_amount_minor bigint default null/);
  assert.match(sql, /invalid_allocation_amount/);
  assert.match(sql, /editable_amount_requires_single_movement/);
  assert.match(sql, /allocation_exceeds_movement_available/);
  assert.match(sql, /allocation_exceeds_title_balance/);
  assert.match(sql, /v_alloc := coalesce\(p_amount_minor, v_available\)/);
  assert.match(sql, /drop function if exists public\.confirm_bank_title_allocation\(uuid, uuid, uuid, text, uuid\[\], text, text\)/);
  assert.match(sql, /grant execute on function public\.confirm_bank_title_allocation\(uuid, uuid, uuid, text, uuid\[\], text, text, bigint\) to service_role/);
});

test("modal da baixa: valor editável, exceção pede justificativa, exato mostra memória", () => {
  const root = process.cwd();
  const dialog = fs.readFileSync(
    path.join(root, "app/components/finance/settlement-confirm-dialog.tsx"), "utf8");
  assert.match(dialog, /Valor da baixa/);
  assert.match(dialog, /Justificativa da baixa parcial/);
  assert.match(dialog, /Memória do match/);
  assert.match(dialog, /confirmDisabled=\{!evaluation\?\.ok \|\| !justificationReady\}/);
  const hook = fs.readFileSync(
    path.join(root, "app/workspaces/operational/use-operational-workspace.ts"), "utf8");
  // Baixa individual não usa mais window.confirm nem texto fixo de "match exato".
  assert.doesNotMatch(hook, /Confirmar baixa do título \$\{targetTitle\.documentNumber\} com casamento exato/);
  assert.match(hook, /setPendingSettlement\(\{/);
  assert.match(hook, /evaluation\.exception[\s\S]{0,120}pendingSettlement\.justification\.trim\(\)[\s\S]{0,80}matchMemory\(record, title\)/);
  const workspace = fs.readFileSync(
    path.join(root, "app/workspaces/operational-workspace.tsx"), "utf8");
  assert.match(workspace, /<SettlementConfirmDialog/);
});
