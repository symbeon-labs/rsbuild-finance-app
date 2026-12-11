import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { FinancialRecord } from "../lib/finance.js";
import type { ReceivableTitle, ReconciliationMatch } from "../lib/reconciliation.js";
import {
  buildBankAllocationRequest,
  buildFallbackSettlementRequest,
  canUseTransactionalBankAllocation,
  getReadyToSettleMatches
} from "../lib/title-settlement.js";

const TITLE_UUID = "11111111-1111-4111-8111-111111111111";
const MOVE_UUID = "22222222-2222-4222-8222-222222222222";

function makeTitle(overrides: Partial<ReceivableTitle> = {}): ReceivableTitle {
  return {
    id: TITLE_UUID,
    documentNumber: "NF-100",
    customerName: "Cliente Teste Ltda",
    amount: 1000,
    balance: 1000,
    dueDate: "2026-11-20",
    category: "receivable",
    status: "pendente",
    ...overrides
  };
}

function makeRecord(overrides: Partial<FinancialRecord> = {}): FinancialRecord {
  return {
    id: MOVE_UUID,
    date: "2026-11-20",
    description: "PIX RECEBIDO CLIENTE TESTE",
    amount: 1000,
    direction: "entrada",
    category: "Recebimento",
    source: "Itaú 0341",
    status: "pendente",
    ...overrides
  };
}

test("getReadyToSettleMatches excludes already settled and cancelled titles", () => {
  const openReady: ReconciliationMatch = {
    title: makeTitle({ id: TITLE_UUID, status: "pendente" }),
    statementRecord: makeRecord(),
    confidence: "exato",
    amountDifference: 0,
    suggestedStatus: "pronto_para_baixa",
    notes: []
  };
  const alreadySettled: ReconciliationMatch = {
    title: makeTitle({ id: "33333333-3333-4333-8333-333333333333", status: "baixado" }),
    confidence: "documental",
    amountDifference: 0,
    suggestedStatus: "pronto_para_baixa",
    notes: []
  };
  const divergent: ReconciliationMatch = {
    title: makeTitle({ id: "44444444-4444-4444-8444-444444444444", status: "pendente" }),
    statementRecord: makeRecord({ amount: 1050 }),
    confidence: "aproximado",
    amountDifference: 50,
    suggestedStatus: "divergente",
    notes: []
  };

  const ready = getReadyToSettleMatches([openReady, alreadySettled, divergent]);
  assert.equal(ready.length, 1);
  assert.equal(ready[0].title.id, TITLE_UUID);
});

test("canUseTransactionalBankAllocation supports receivable and payable UUID pairs within balance", () => {
  const payable = makeTitle({ category: "payable", amount: 500, balance: 500 });
  const debit = makeRecord({ direction: "saída", amount: 500 });
  assert.equal(canUseTransactionalBankAllocation(payable, debit), true);

  const req = buildBankAllocationRequest(payable, debit);
  assert.equal(req.direction, "payable");
  assert.equal(req.status, "exact");
  assert.deepEqual(req.movementIds, [MOVE_UUID]);

  // Juros acima do saldo cai para o fallback de baixa confirmada em /api/settlements
  assert.equal(canUseTransactionalBankAllocation(payable, makeRecord({ amount: 510 })), false);
  // Movimento já conciliado ou ID sintético não-UUID também usa fallback seguro
  assert.equal(canUseTransactionalBankAllocation(payable, makeRecord({ status: "conciliado" })), false);
  assert.equal(canUseTransactionalBankAllocation(makeTitle({ id: "tit-101" }), debit), false);
});

test("buildFallbackSettlementRequest omits non-UUID receivableTitleId and supports manual payable settlement", () => {
  const synthetic = buildFallbackSettlementRequest(makeTitle({ id: "tit-101" }), null, "2026-11-25");
  assert.equal(synthetic.receivableTitleId, undefined);
  assert.equal(synthetic.titleId, undefined);
  assert.equal(synthetic.settlementDate, "2026-11-25");

  const manualPayable = buildFallbackSettlementRequest(makeTitle({ category: "payable", amount: 250, balance: 250 }), null, "2026-11-25");
  assert.equal(manualPayable.direction, "payable");
  assert.equal(manualPayable.titleId, TITLE_UUID);
  assert.equal(manualPayable.receivableTitleId, undefined);
  assert.equal(manualPayable.amount, 250);
});

test("BaixasView wires single title settlement without alert placeholder", () => {
  const root = process.cwd();
  const baixas = fs.readFileSync(path.join(root, "app/components/finance/baixas-view.tsx"), "utf8");
  const conciliacao = fs.readFileSync(path.join(root, "app/components/finance/conciliacao-view.tsx"), "utf8");
  const workspace = fs.readFileSync(path.join(root, "app/workspaces/operational-workspace.tsx"), "utf8");

  assert.doesNotMatch(baixas, /Baixa individual - implementar/);
  assert.match(baixas, /onConfirmSingleTitleSettlement/);
  assert.match(conciliacao, /onConfirmSingleTitleSettlement=\{ctx\.onConfirmSingleTitleSettlement\}/);
  assert.match(workspace, /onConfirmSingleTitleSettlement=\{handleConfirmSingleTitleSettlement\}/);
});
