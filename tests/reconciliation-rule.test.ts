import assert from "node:assert/strict";
import test from "node:test";
import { suggestBankTitleMatches } from "../lib/bank-title-reconciliation";
import { matchTitlesWithRecords } from "../lib/reconciliation";
import { matchFinancialTitlesWithRecords } from "../lib/reconciliation-engine";
import { buildTitleCandidates, suggestionSummary } from "../lib/reconciliation-candidates";
import { suggestOmieCandidates } from "../lib/reconciliation-suggestions";
import { matchRecords } from "../lib/finance";
import { getReadyToSettleMatches, canUseTransactionalBankAllocation } from "../lib/title-settlement";
import { matchMemory } from "../lib/match-memory";
import {
  countReady, isAggregateMovement, isExactAmount, readyKind,
  RECONCILIATION_RULE, resolveAllocationObservation,
} from "../lib/reconciliation-rule";

// Casos reais de QA (Mundo do Sabor): resumo SafraPay e tarifa PIX QR são
// agregados; exato liquidado R$ 488,46 confere sem baixar; parcial confere.
const safraPayTitle: any = {
  id: "t-safra", documentNumber: "9001", customerName: "SAFRAPAY MASTER",
  amount: 1000, balance: 1000, dueDate: "2026-11-10", status: "pendente", category: "receivable",
};
const safraPaySummary: any = {
  id: "r-safra", date: "2026-11-10", amount: 1000, direction: "entrada", status: "pendente",
  description: "RESUMO VENDAS CARTAO CRED SAFRAPAY MASTER 9001",
};
const feeTitle: any = {
  id: "t-fee", documentNumber: "1", customerName: "SAFRAPAY",
  amount: 1.5, balance: 1.5, dueDate: "2026-11-10", status: "pendente", category: "payable",
};
const feeRecord: any = {
  id: "r-fee", date: "2026-11-10", amount: -1.5, direction: "saída", status: "pendente",
  description: "TAR PIX QR CODE SAFRAPAY",
};

test("P0: resumo SafraPay nunca vira pronto/sugestão em nenhum motor", () => {
  assert.equal(isAggregateMovement(safraPaySummary.description), true);
  // Mesa/Central
  const summary = suggestionSummary([safraPaySummary], [safraPayTitle]);
  assert.equal(summary.readyCount, 0);
  assert.equal(summary.settleCount, 0);
  assert.equal(summary.suggestedCount, 0);
  assert.equal(buildTitleCandidates([safraPaySummary], [safraPayTitle]).size, 0);
  // Documental/exato
  const matches = matchTitlesWithRecords([safraPayTitle], [safraPaySummary]);
  assert.equal(matches[0].suggestedStatus, "nao_identificado");
  assert.equal(getReadyToSettleMatches(matches).length, 0);
  assert.equal(canUseTransactionalBankAllocation(
    { ...safraPayTitle, id: "11111111-1111-4111-8111-111111111111" },
    { ...safraPaySummary, id: "22222222-2222-4222-8222-222222222222" }
  ), false);
  // Banco↔título (rota bank-suggestions + Rubi), inclusive provável opt-in
  assert.deepEqual(suggestBankTitleMatches(
    [{ id: "t-safra", direction: "receivable", counterparty: "SAFRAPAY MASTER", documentNumber: "9001", dueDate: "2026-11-10", amountMinor: 100000, remainingMinor: 100000 }],
    [{ id: "r-safra", transactionDate: "2026-11-10", description: safraPaySummary.description, amountMinor: 100000, direction: "entrada", sourceRecordId: null, availableMinor: 100000 }],
    { allowValueDateProbable: true }
  ), []);
  // Bidirecional (Rubi)
  const rubi = matchFinancialTitlesWithRecords(
    [{ id: "t-safra", documentNumber: "9001", counterpartyName: "SAFRAPAY MASTER", amount: 1000, dueDate: "2026-11-10", direction: "entrada", status: "pendente" }],
    [safraPaySummary]
  );
  assert.equal(rubi[0].status, "no_match");
  assert.equal(rubi[0].candidates.length, 0);
  // Candidatos Omie da mesa e motor legado
  assert.deepEqual(suggestOmieCandidates(safraPaySummary, [
    { id: "o1", date: "2026-11-10", description: "SAFRAPAY MASTER", amount: 1000, direction: "entrada", documentNumber: "9001" } as any,
  ]), []);
  const legacy = matchRecords([safraPaySummary], [
    { id: "o1", date: "2026-11-10", description: "SAFRAPAY MASTER 9001", amount: 1000, direction: "entrada", documentNumber: "9001" } as any,
  ]);
  assert.equal(legacy.matched.length, 0);
  assert.equal(legacy.unmatchedBank.length, 1);
});

test("P0: tarifa PIX QR nunca vira exato/pronto", () => {
  assert.equal(isAggregateMovement(feeRecord.description), true);
  assert.equal(suggestionSummary([feeRecord], [feeTitle]).readyCount, 0);
  assert.equal(matchTitlesWithRecords([feeTitle], [feeRecord])[0].suggestedStatus, "nao_identificado");
  assert.deepEqual(suggestBankTitleMatches(
    [{ id: "t-fee", direction: "payable", counterparty: "SAFRAPAY", documentNumber: "1", dueDate: "2026-11-10", amountMinor: 150, remainingMinor: 150 }],
    [{ id: "r-fee", transactionDate: "2026-11-10", description: feeRecord.description, amountMinor: -150, direction: "saída", sourceRecordId: null, availableMinor: 150 }],
    { allowValueDateProbable: true }
  ), []);
});

test("contadores fonte única: exato liquidado confere, exato aberto baixa, parcial não é ready", () => {
  const records: any[] = [
    { id: "r1", date: "2026-11-10", description: "PIX MARINHO NORDESTE", amount: 488.46, direction: "entrada", status: "pendente" },
    { id: "r2", date: "2026-11-10", description: "PIX PADARIA ESTRELA", amount: 850, direction: "entrada", status: "pendente" },
    { id: "r3", date: "2026-11-10", description: "PIX KANONA NORDESTE", amount: 100, direction: "entrada", status: "pendente" },
  ];
  const titles: any[] = [
    { id: "t1", documentNumber: "2", customerName: "MARINHO NORDESTE", amount: 488.46, balance: 0, paidAmount: 488.46, dueDate: "2026-11-01", settlementDate: "2026-11-10", status: "baixado", category: "receivable" },
    { id: "t2", documentNumber: "3", customerName: "PADARIA ESTRELA", amount: 850, balance: 850, dueDate: "2026-11-10", status: "pendente", category: "receivable" },
    // Parcial/aproximado dentro da tolerância da mesa (5%): sugere, não é ready.
    { id: "t3", documentNumber: "4", customerName: "KANONA NORDESTE", amount: 103, balance: 103, dueDate: "2026-11-10", status: "pendente", category: "receivable" },
  ];
  const summary = suggestionSummary(records, titles);
  assert.equal(summary.conferenceCount, 1);
  assert.equal(summary.conferenceAmount, 488.46);
  assert.equal(summary.settleCount, 1);
  assert.equal(summary.settleAmount, 850);
  assert.equal(summary.readyCount, 2);
  assert.equal(summary.titleCandidatesByBankId.get("r3")?.[0].confidence, "aproximado");
  assert.equal(readyKind(summary.titleCandidatesByBankId.get("r1")), "conferir");
  assert.equal(readyKind(summary.titleCandidatesByBankId.get("r2")), "baixar");
  assert.equal(readyKind(summary.titleCandidatesByBankId.get("r3")), null);
  // countReady direto (mesma fonte) concorda com o summary.
  assert.deepEqual(countReady(records, summary.titleCandidatesByBankId), {
    readyCount: 2, readyAmount: 1338.46,
    conferenceCount: 1, conferenceAmount: 488.46,
    settleCount: 1, settleAmount: 850,
  });
});

test("documental com juros identifica mas não vira pronto; exato documental vira", () => {
  const title: any = {
    id: "t1", documentNumber: "NF-4581", customerName: "Distribuidora Salvador",
    amount: 3200.5, balance: 3200.5, dueDate: "2026-04-12", status: "pendente", category: "receivable",
  };
  const withInterest: any = {
    id: "r1", date: "2026-04-12", description: "PIX Recebido NF-4581",
    amount: 3250.5, direction: "entrada", status: "pendente",
  };
  const [divergent] = matchTitlesWithRecords([title], [withInterest]);
  // Régua única: documental com juros é aproximado/divergente com a
  // identificação nomeada; documental exato é exato pronto.
  assert.equal(divergent.confidence, "aproximado");
  assert.equal(divergent.suggestedStatus, "divergente");
  assert.ok(divergent.notes.some((n: string) => n.includes("NF-4581")));
  const [exact] = matchTitlesWithRecords([title], [{ ...withInterest, amount: 3200.5 }]);
  assert.equal(exact.confidence, "exato");
  assert.equal(exact.suggestedStatus, "pronto_para_baixa");
});

test("régua congelada: janela 14 e exato = mesmo centavo em todos os motores", () => {
  assert.equal(RECONCILIATION_RULE.windowDays, 14);
  assert.equal(isExactAmount(100, 100.01), false);
  assert.equal(isExactAmount(-100, 100), true);
  // Banco↔título: exato a 10 dias agora segue a janela da mesa (antes 7).
  const suggestions = suggestBankTitleMatches(
    [{ id: "t1", direction: "payable", counterparty: "Fornecedor Alfa", documentNumber: "1", dueDate: "2026-11-01", amountMinor: 10000, remainingMinor: 10000 }],
    [{ id: "m1", transactionDate: "2026-11-11", description: "PIX FORNECEDOR ALFA", amountMinor: -10000, direction: "saída", sourceRecordId: null, availableMinor: 10000 }]
  );
  assert.equal(suggestions[0]?.status, "exact");
  // Parcial banco↔título preserva saldo (caso QA de baixa parcial).
  const partial = suggestBankTitleMatches(
    [{ id: "t1", direction: "payable", counterparty: "Fornecedor Alfa", documentNumber: "1", dueDate: "2026-11-10", amountMinor: 10000, remainingMinor: 10000 }],
    [{ id: "m1", transactionDate: "2026-11-10", description: "PIX FORNECEDOR ALFA", amountMinor: -4000, direction: "saída", sourceRecordId: null, availableMinor: 4000 }]
  );
  assert.equal(partial[0]?.status, "partial");
  assert.equal(partial[0]?.remainingAfterMinor, 6000);
});

test("memória persiste na baixa: justification não se perde atrás da observation", () => {
  const memory = matchMemory(
    { amount: 488.46, date: "2026-11-10", direction: "entrada" },
    { amount: 488.46, balance: 488.46, dueDate: "2026-11-10", customerName: "MARINHO NORDESTE", documentNumber: "2" }
  );
  const observation = resolveAllocationObservation({
    justification: memory,
    observation: "Baixa conciliada via Mesa de Conciliação · 2",
  });
  assert.ok(observation?.startsWith("Por que o motor relacionou: valor exato"));
  assert.ok(observation?.includes("Mesa de Conciliação"));
  assert.equal(resolveAllocationObservation({}), null);
  assert.equal(resolveAllocationObservation({ justification: "  só memória  " }), "só memória");
});
