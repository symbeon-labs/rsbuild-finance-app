import test from "node:test";
import assert from "node:assert/strict";
import { availableMinorFor, buildUsedMinorByMovement } from "../lib/available-minor";
import { suggestBankTitleMatches, type BankMovement, type FinancialTitle } from "../lib/bank-title-reconciliation";
import { auditBankReconciliation } from "../lib/rubi-execution/domain";
import type { FinancialRecord } from "../lib/finance";

test("availableMinor: subtrai alocação confirmada e baixa, com fallback source_record_id", () => {
  const used = buildUsedMinorByMovement(
    [{ financialRecordId: "mov-1", amountMinor: 30000 }],
    [
      { financialRecordId: "mov-1", sourceRecordId: null, amountMinor: 20000 },
      { financialRecordId: null, sourceRecordId: "mov-2", amountMinor: 50000 },
      { financialRecordId: null, sourceRecordId: null, amountMinor: 99900 }
    ]
  );
  assert.equal(availableMinorFor(100000, "mov-1", used), 50000);
  assert.equal(availableMinorFor(100000, "mov-2", used), 50000);
  assert.equal(availableMinorFor(100000, "mov-3", used), 100000);
});

test("availableMinor: piso zero quando o consumido passa do valor do movimento", () => {
  const used = buildUsedMinorByMovement(
    [{ financialRecordId: "mov-1", amountMinor: 150000 }],
    []
  );
  assert.equal(availableMinorFor(100000, "mov-1", used), 0);
});

test("mesa e Rubi usam a mesma régua: sugestões idênticas com consumo parcial", () => {
  // Movimento de R$ 1.000 com R$ 400 já baixados: disponível R$ 600, que é
  // exatamente o saldo do título. Pela régua do valor cheio não seria exato.
  const used = buildUsedMinorByMovement(
    [],
    [{ financialRecordId: "mov-1", sourceRecordId: null, amountMinor: 40000 }]
  );
  const movements: BankMovement[] = [
    {
      id: "mov-1", transactionDate: "2026-12-10", description: "PIX CLIENTE ALFA",
      amountMinor: 100000, direction: "entrada", sourceRecordId: null,
      availableMinor: availableMinorFor(100000, "mov-1", used)
    },
    {
      id: "mov-2", transactionDate: "2026-12-10", description: "PIX CLIENTE BETA",
      amountMinor: 70000, direction: "entrada", sourceRecordId: null,
      availableMinor: availableMinorFor(70000, "mov-2", buildUsedMinorByMovement(
        [], [{ financialRecordId: "mov-2", sourceRecordId: null, amountMinor: 70000 }]
      ))
    }
  ];
  const titles: FinancialTitle[] = [{
    id: "title-1", direction: "receivable", counterparty: "Cliente Alfa",
    documentNumber: null, dueDate: "2026-12-10",
    amountMinor: 100000, remainingMinor: 60000
  }];
  const records: FinancialRecord[] = movements.map((m) => ({
    id: m.id, date: m.transactionDate, description: m.description,
    amount: m.amountMinor / 100, direction: m.direction,
    category: "", source: "OFX", status: "pendente"
  }));

  // Mesa: rota bank-suggestions filtra availableMinor > 0 e sugere.
  const mesaSuggestions = suggestBankTitleMatches(
    titles, movements.filter((m) => m.availableMinor > 0)
  );
  assert.equal(mesaSuggestions.length, 1);
  assert.equal(mesaSuggestions[0].status, "exact");
  assert.equal(mesaSuggestions[0].matchedMinor, 60000);

  // Rubi: auditoria governada sobre os mesmos movimentos e títulos.
  const rubi = auditBankReconciliation({ movements, titles, records });
  assert.equal(rubi.movementsAvailable, 1);
  assert.equal(rubi.exact, mesaSuggestions.filter((s) => s.status === "exact").length);
  assert.equal(rubi.probable, mesaSuggestions.filter((s) => s.status === "probable").length);
  assert.equal(rubi.partial, mesaSuggestions.filter((s) => s.status === "partial").length);
  assert.equal(rubi.grouped, mesaSuggestions.filter((s) => s.status === "grouped").length);
  assert.equal(rubi.ambiguous, mesaSuggestions.filter((s) => s.status === "ambiguous").length);
});
