/**
 * URO shadow run sobre um lote exportado (somente leitura/simulação).
 *
 * Não escreve no banco, não baixa título, não autoriza liquidação:
 * roda os três motores existentes, adapta as saídas para observações URO,
 * consolida e imprime só métricas agregadas (sem nome, documento ou
 * descrição de contraparte).
 *
 * Uso:
 *   npx tsx scripts/uro-shadow.ts <lote.json>
 *
 * Formato do lote (exportado do tenant QA, fora do repositório):
 *   { organizationId, movements[], payables[], receivables[],
 *     allocations[], settlements[] }
 * com as colunas cruas de financial_records / payable_titles /
 * receivable_titles / payable_payment_allocations / settlements.
 */
import { readFileSync } from "node:fs";
import { availableMinorFor, buildUsedMinorByMovement } from "../lib/available-minor";
import { suggestBankTitleMatches, type BankMovement, type FinancialTitle as BankTitle } from "../lib/bank-title-reconciliation";
import { matchFinancialTitlesWithRecords, type FinancialTitle } from "../lib/reconciliation-engine";
import { matchRecords, type FinancialRecord, type OmieRecord } from "../lib/finance";
import { adaptBankOmieResults, adaptBankTitleSuggestions, adaptBidirectionalResults } from "../lib/uro-adapters";
import { runUroShadow } from "../lib/unified-reconciliation-orchestrator";
import { auditBankReconciliation } from "../lib/rubi-execution/domain";

type Row = Record<string, unknown>;
const str = (v: unknown) => (v == null ? "" : String(v));
const num = (v: unknown) => Number(v ?? 0);
const orNull = (v: unknown) => (v == null ? null : String(v));

function main(): void {
  const path = process.argv[2];
  if (!path) throw new Error("uso: npx tsx scripts/uro-shadow.ts <lote.json>");
  const batch = JSON.parse(readFileSync(path, "utf8")) as {
    organizationId: string;
    movements: Row[]; payables: Row[]; receivables: Row[];
    allocations: Row[]; settlements: Row[];
  };
  const organizationId = batch.organizationId;

  // Régua única de availableMinor (mesa + Rubi).
  const used = buildUsedMinorByMovement(
    batch.allocations.map((r) => ({ financialRecordId: orNull(r.financial_record_id), amountMinor: num(r.amount_minor) })),
    batch.settlements.map((r) => ({
      financialRecordId: orNull(r.financial_record_id),
      sourceRecordId: orNull(r.source_record_id),
      amountMinor: num(r.amount_minor)
    }))
  );

  const movements: BankMovement[] = batch.movements.map((r) => ({
    id: str(r.id),
    transactionDate: str(r.transaction_date).slice(0, 10),
    description: str(r.description),
    amountMinor: num(r.amount_minor),
    direction: r.direction === "saída" ? "saída" : "entrada",
    sourceRecordId: orNull(r.source_record_id),
    availableMinor: availableMinorFor(num(r.amount_minor), str(r.id), used)
  }));

  const titles: BankTitle[] = [
    ...batch.payables.map((r): BankTitle => ({
      id: str(r.id), direction: "payable", counterparty: str(r.supplier_name),
      documentNumber: orNull(r.document_number), dueDate: str(r.due_date).slice(0, 10),
      amountMinor: num(r.amount_minor),
      remainingMinor: Math.max(0, num(r.balance_minor ?? num(r.amount_minor) - num(r.paid_amount_minor)))
    })),
    ...batch.receivables.map((r): BankTitle => ({
      id: str(r.id), direction: "receivable", counterparty: str(r.customer_name),
      documentNumber: orNull(r.document_number), dueDate: str(r.due_date).slice(0, 10),
      amountMinor: num(r.amount_minor),
      remainingMinor: Math.max(0, num(r.balance_minor ?? num(r.amount_minor) - num(r.paid_amount_minor)))
    }))
  ];

  const records: FinancialRecord[] = movements.map((m) => ({
    id: m.id, date: m.transactionDate, description: m.description,
    amount: m.amountMinor / 100, direction: m.direction,
    category: "", source: "OFX", status: "pendente",
    sourceRecordId: m.sourceRecordId ?? undefined
  }));

  const engineTitles: FinancialTitle[] = titles.map((t) => ({
    id: t.id, documentNumber: t.documentNumber ?? undefined,
    counterpartyName: t.counterparty, amount: t.remainingMinor / 100,
    dueDate: t.dueDate, direction: t.direction === "payable" ? "saída" : "entrada",
    status: "pendente"
  }));

  // Motor A: bidirecional conservador. Motor B: sugestões banco↔título
  // (mesa). Motor C: banco↔Omie sobre os mesmos títulos abertos.
  const resultsA = matchFinancialTitlesWithRecords(engineTitles, records);
  const suggestionsB = suggestBankTitleMatches(titles, movements.filter((m) => m.availableMinor > 0));
  const omieRecords: OmieRecord[] = titles.map((t) => ({
    id: t.id, date: t.dueDate, description: t.counterparty,
    amount: t.remainingMinor / 100,
    direction: t.direction === "payable" ? "saída" : "entrada",
    documentNumber: t.documentNumber ?? undefined
  }));
  const resultsC = matchRecords(records, omieRecords);

  const observations = [
    ...adaptBidirectionalResults(organizationId, resultsA),
    ...adaptBankTitleSuggestions(organizationId, suggestionsB, movements),
    ...adaptBankOmieResults(organizationId, resultsC, (bank, omie) => omie?.id ?? bank?.id ?? "")
  ];
  const shadow = runUroShadow({
    runId: `shadow-${new Date().toISOString().slice(0, 10)}`,
    organizationId,
    observations
  });

  // Mesa × Rubi na mesma régua e no mesmo escopo: contagens idênticas.
  const mesa = {
    titlesConsidered: titles.length,
    movementsAvailable: movements.filter((m) => m.availableMinor > 0).length,
    exact: suggestionsB.filter((s) => s.status === "exact").length,
    probable: suggestionsB.filter((s) => s.status === "probable").length,
    partial: suggestionsB.filter((s) => s.status === "partial").length,
    grouped: suggestionsB.filter((s) => s.status === "grouped").length,
    ambiguous: suggestionsB.filter((s) => s.status === "ambiguous").length
  };
  const rubi = auditBankReconciliation({ movements, titles, records });

  // Divergências de régua medidas no lote.
  const partiallyUsed = movements.filter((m) => m.availableMinor < m.amountMinor);
  const rpcDivergent = movements.filter((m) => {
    // RPC da baixa: só a tabela da direção, sem fallback source_record_id.
    const rpcUsed = m.direction === "saída"
      ? batch.allocations.filter((a) => orNull(a.financial_record_id) === m.id)
          .reduce((sum, a) => sum + num(a.amount_minor), 0)
      : batch.settlements.filter((s) => orNull(s.financial_record_id) === m.id)
          .reduce((sum, s) => sum + num(s.amount_minor), 0);
    return Math.max(0, m.amountMinor - rpcUsed) !== m.availableMinor;
  });

  const byStatus = (status: string) => shadow.decisions.filter((d) => d.status === status).length;
  console.log(JSON.stringify({
    lote: {
      movimentosPendentes: movements.length,
      titulosAbertos: titles.length,
      alocacoesConfirmadas: batch.allocations.length,
      baixasConfirmadasExportadas: batch.settlements.length,
      periodoMovimentos: [
        movements.reduce((min, m) => (m.transactionDate < min ? m.transactionDate : min), "9999-12-31"),
        movements.reduce((max, m) => (m.transactionDate > max ? m.transactionDate : max), "0000-01-01")
      ]
    },
    motores: {
      A_bidirecional: {
        matched: resultsA.filter((r) => r.status === "matched").length,
        pendingReview: resultsA.filter((r) => r.status === "pending_review").length,
        exception: resultsA.filter((r) => r.status === "exception").length,
        noMatch: resultsA.filter((r) => r.status === "no_match").length
      },
      B_banco_titulo: mesa,
      C_banco_omie: {
        matched: resultsC.matched.length,
        automatic: resultsC.matched.filter((r) => r.matchType === "automatic").length,
        unmatchedBank: resultsC.unmatchedBank.length,
        unmatchedOmie: resultsC.unmatchedOmie.length
      }
    },
    uro: {
      ...shadow.metrics,
      settlementAuthorizedEmAlguma: shadow.decisions.some((d) => d.settlementAuthorized !== false),
      acordos: shadow.decisions
        .filter((d) => d.status === "AGREEMENT")
        .map((d) => ({ motores: d.supportingEngines, movimentos: d.counterpartIds.length }))
    },
    mesaVsRubi: { mesa, rubi, identicas: JSON.stringify(mesa) === JSON.stringify({
      titlesConsidered: rubi.titlesConsidered, movementsAvailable: rubi.movementsAvailable,
      exact: rubi.exact, probable: rubi.probable, partial: rubi.partial,
      grouped: rubi.grouped, ambiguous: rubi.ambiguous
    }) },
    divergenciasRegua: {
      movimentosParcialmenteConsumidos: partiallyUsed.length,
      somaConsumidaMinor: partiallyUsed.reduce((sum, m) => sum + (m.amountMinor - m.availableMinor), 0),
      movimentosDivergentesRpcBaixa: rpcDivergent.length
    },
    decisoesPorStatus: {
      AGREEMENT: byStatus("AGREEMENT"),
      PARTIAL_AGREEMENT: byStatus("PARTIAL_AGREEMENT"),
      AMBIGUOUS: byStatus("AMBIGUOUS"),
      CONFLICT: byStatus("CONFLICT"),
      INSUFFICIENT_EVIDENCE: byStatus("INSUFFICIENT_EVIDENCE"),
      REJECTED: byStatus("REJECTED")
    }
  }, null, 2));
}

main();
