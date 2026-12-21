import test from "node:test";
import assert from "node:assert/strict";
import { buildTitleCandidates } from "../lib/reconciliation-candidates.js";
import {
  buildExactConferenceDecision,
  classifyMatchSituation,
  deskCounters,
  filterDeskBySituationAndBank,
} from "../lib/reconciliation-journey.js";
import type { FinancialRecord } from "../lib/finance.js";
import type { ReceivableTitle } from "../lib/reconciliation.js";

/**
 * E2E da jornada provada no QA (2026-12-21), seed isolado, sem dado real:
 * mesa Pendentes -> filtros situação Exato + banco -> exato contra título
 * liquidado Omie (saldo zero) -> decisão do modal com memória -> contadores
 * movem -> nenhuma nova baixa.
 */
const bankKeyOf = (r: FinancialRecord) => `${r.bankName}::${r.accountId}`;

function seed() {
  const records: FinancialRecord[] = [
    { id: "mov-exato", date: "2026-12-17", description: "PIX RECEBIDO CLIENTE EXEMPLO", amount: 488.46, direction: "entrada", category: "Não classificado", source: "OFX", status: "pendente", bankName: "Banco Safra", accountId: "588764-1" },
    { id: "mov-parcial", date: "2026-12-17", description: "PIX RECEBIDO OUTRO", amount: 4000, direction: "entrada", category: "Não classificado", source: "OFX", status: "pendente", bankName: "Banco Safra", accountId: "588764-1" },
    { id: "mov-outro-banco", date: "2026-12-17", description: "PIX RECEBIDO CLIENTE EXEMPLO", amount: 488.46, direction: "entrada", category: "Não classificado", source: "OFX", status: "pendente", bankName: "Itaú", accountId: "99656-7" },
  ];
  const titles: ReceivableTitle[] = [
    // Liquidado no Omie: saldo zero, pago = valor do movimento (regressão #340).
    { id: "tit-liquidado", documentNumber: "00000001", customerName: "CLIENTE EXEMPLO", amount: 488.46, dueDate: "2026-12-17", balance: 0, paidAmount: 488.46, status: "baixado" },
    { id: "tit-parcial", documentNumber: "00000002", customerName: "OUTRO", amount: 2642.92, dueDate: "2026-12-17", balance: 2642.92, status: "pendente" },
  ];
  return { records, titles };
}

test("jornada: filtro exato+banco isola, modal decide com memória, contadores movem, sem baixa", () => {
  const { records, titles } = seed();
  const candidates = buildTitleCandidates(records, titles);

  const exact = records[0];
  assert.equal(classifyMatchSituation(exact, candidates.get(exact.id)), "exact",
    "título liquidado saldo zero não pode descartar o match exato");

  const filtered = filterDeskBySituationAndBank(
    records, candidates, { situation: "exact", bankKey: "Banco Safra::588764-1" }, bankKeyOf);
  assert.deepEqual(filtered.map((r) => r.id), ["mov-exato"]);

  const before = deskCounters(records, new Set());
  const decision = buildExactConferenceDecision(filtered[0], titles[0]);
  assert.equal(decision.decisionType, "manual_match");
  assert.equal(decision.evidenceType, "receivable_title");
  assert.equal(decision.createsSettlement, false);
  assert.match(decision.justification, /valor exato/);
  assert.match(decision.justification, /sem nova baixa/);

  const after = deskCounters(records, new Set([decision.recordId]));
  assert.equal(after.pendingCount, before.pendingCount - 1);
  assert.equal(after.decidedCount, 1);
  assert.ok(Math.abs(after.decidedAmount - 488.46) < 0.005);
});

test("jornada bloqueia parcial e título em aberto na conferência exata", () => {
  const { records, titles } = seed();
  assert.throws(() => buildExactConferenceDecision(records[1], titles[1]), /só para título já liquidado/);
  assert.throws(
    () => buildExactConferenceDecision(records[1], { ...titles[0], id: "x" }),
    /Valor divergente/);
});
