import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildTitleCandidates, suggestionSummary,
} from "../lib/reconciliation-candidates";
import { countReady } from "../lib/reconciliation-rule";
import { classifyMatchSituation } from "../lib/reconciliation-journey";
import { buildBatchPreparer, exactReadyCounts, exactReadyDispositions } from "../lib/batch-match-plan";
import { matchTitlesWithRecords } from "../lib/reconciliation";
import { getReadyToSettleMatches } from "../lib/title-settlement";
import { suggestBankTitleMatches } from "../lib/bank-title-reconciliation";
import { matchFinancialTitlesWithRecords } from "../lib/reconciliation-engine";
import { activeDecisionRecordIds, reconciledCounts } from "../lib/reconciled-counter-server";

const record = (over: any = {}) => ({
  id: "r1", date: "2026-11-10", description: "PIX MARINHO NORDESTE", amount: 100,
  direction: "entrada", status: "pendente", category: "Não classificado", source: "OFX", ...over,
});
const title = (over: any = {}) => ({
  id: "t1", documentNumber: "12345", customerName: "MARINHO NORDESTE LTDA", amount: 100,
  balance: 100, dueDate: "2026-11-12", status: "pendente", category: "receivable", ...over,
});

test("lote4: card = chip/filtro = lista = lote na mesma disposição (duplicado não infla)", () => {
  // Dois movimentos exatos para o MESMO título liquidado + um exato aberto.
  const records = [
    record({ id: "r1" }),
    record({ id: "r2", date: "2026-11-11" }),
    record({ id: "r3", description: "PIX OUTRA EMPRESA", amount: 50 }),
  ] as any;
  const titles = [
    title({ status: "baixado", balance: 0, paidAmount: 100, settlementDate: "2026-11-10" }),
    title({ id: "t2", documentNumber: "99999", customerName: "OUTRA EMPRESA LTDA", amount: 50, balance: 50 }),
  ] as any;
  const summary = suggestionSummary(records, titles);
  // Card (summary/countReady): 1 conferir + 1 baixar, duplicado fora.
  assert.equal(summary.conferenceCount, 1);
  assert.equal(summary.settleCount, 1);
  assert.equal(summary.readyCount, 2);
  assert.deepEqual(countReady(records, summary.titleCandidatesByBankId), {
    readyCount: 2, readyAmount: 150,
    conferenceCount: 1, conferenceAmount: 100,
    settleCount: 1, settleAmount: 50,
  });
  // Chip/filtro Exatos prontos: mesma contagem.
  const chipExact = records.filter(
    (r: any) => classifyMatchSituation(r, summary.titleCandidatesByBankId.get(r.id)) === "exact"
  );
  assert.equal(chipExact.length, summary.readyCount);
  // Lista (disposição por linha): mesma contagem.
  const dispositions = exactReadyDispositions(records, summary.titleCandidatesByBankId);
  assert.deepEqual(exactReadyCounts(dispositions), { conferir: 1, baixar: 1, total: 2 });
  // Lote (preparador): mesmos itens; duplicado é revisão nomeada.
  const preparer = buildBatchPreparer(records, summary.titleCandidatesByBankId);
  assert.equal(preparer.conferir.items.length, 1);
  assert.equal(preparer.baixar.items.length, 1);
  assert.equal(preparer.revisao.length, 1);
  assert.match(preparer.revisao[0].reason, /duplicado|outro movimento/);
});

test("lote4: chip Exato não conta ambíguo nem aberto aproximado", () => {
  const records = [record()] as any;
  const titles = [title(), title({ id: "t2", documentNumber: "54321" })] as any;
  const summary = suggestionSummary(records, titles);
  assert.equal(summary.readyCount, 0);
  assert.equal(classifyMatchSituation(records[0], summary.titleCandidatesByBankId.get("r1")), "partial");
});

test("lote4: mesma entrada mesa × Central (conciliado/ignorado fora dos prontos)", () => {
  const titles = [title()] as any;
  const mesaUniverse = [record(), record({ id: "r2", status: "conciliado" })] as any;
  const centralUniverse = [record()] as any;
  const mesa = suggestionSummary(mesaUniverse, titles);
  const central = suggestionSummary(centralUniverse, titles);
  assert.equal(mesa.readyCount, 1);
  assert.equal(mesa.readyCount, central.readyCount);
  assert.equal(mesa.suggestedCount, central.suggestedCount);
  assert.equal(buildTitleCandidates([record({ status: "ignorado" })] as any, titles).size, 0);
});

test("lote4: conta divergente real nunca é pronto em nenhuma superfície", () => {
  const rec = record({ bankCode: "341", bankName: "Itaú" });
  const tit = title({ bankAccount: "BANCO DO BRASIL · 001" });
  const summary = suggestionSummary([rec] as any, [tit] as any);
  assert.equal(summary.readyCount, 0);
  assert.equal(classifyMatchSituation(rec as any, summary.titleCandidatesByBankId.get("r1")), "partial");
  const preparer = buildBatchPreparer([rec] as any, summary.titleCandidatesByBankId);
  assert.equal(preparer.baixar.items.length, 0);
  assert.match(preparer.revisao[0].reason, /Conta divergente/);
  const [match] = matchTitlesWithRecords([tit] as any, [rec] as any);
  assert.equal(match.suggestedStatus, "divergente");
  assert.equal(getReadyToSettleMatches([match]).length, 0);
  const suggestions = suggestBankTitleMatches(
    [{ id: "t1", direction: "receivable", counterparty: "MARINHO NORDESTE", documentNumber: "12345", dueDate: "2026-11-12", amountMinor: 10000, remainingMinor: 10000, bankAccount: "BANCO DO BRASIL · 001" }],
    [{ id: "r1", transactionDate: "2026-11-10", description: "PIX MARINHO NORDESTE", amountMinor: 10000, direction: "entrada", sourceRecordId: null, availableMinor: 10000, bankCode: "341", bankName: "Itaú" }]
  );
  assert.notEqual(suggestions[0]?.status, "exact");
  const [engine] = matchFinancialTitlesWithRecords(
    [{ id: "t1", documentNumber: "12345", counterpartyName: "MARINHO NORDESTE", amount: 100, dueDate: "2026-11-12", direction: "entrada", status: "pendente", bankAccount: "BANCO DO BRASIL · 001" }],
    [rec] as any
  );
  assert.notEqual(engine.status, "matched");
  // Conta compatível ou desconhecida não trava o exato.
  const ok = suggestionSummary([rec] as any, [title({ bankAccount: "ITAÚ · 341" })] as any);
  assert.equal(ok.readyCount, 1);
  const unknown = suggestionSummary([rec] as any, [title({ bankAccount: "Conta Principal" })] as any);
  assert.equal(unknown.readyCount, 1);
});

test("lote4: agregado nunca pronto em mesa/Central/Rubi/Baixas/Torre/servidor", () => {
  const aggregate = record({ description: "RESUMO VENDAS SAFRAPAY MARINHO NORDESTE" });
  const tit = title();
  assert.equal(suggestionSummary([aggregate] as any, [tit] as any).readyCount, 0);
  assert.equal(buildTitleCandidates([aggregate] as any, [tit] as any).size, 0);
  const [match] = matchTitlesWithRecords([tit] as any, [aggregate] as any);
  assert.equal(match.suggestedStatus, "nao_identificado");
  assert.equal(getReadyToSettleMatches([{ ...match, suggestedStatus: "pronto_para_baixa", statementRecord: aggregate } as any]).length, 0);
  assert.equal(suggestBankTitleMatches(
    [{ id: "t1", direction: "receivable", counterparty: "MARINHO NORDESTE", documentNumber: "12345", dueDate: "2026-11-12", amountMinor: 10000, remainingMinor: 10000 }],
    [{ id: "r1", transactionDate: "2026-11-10", description: aggregate.description, amountMinor: 10000, direction: "entrada", sourceRecordId: null, availableMinor: 10000 }]
  ).length, 0);
  const [engine] = matchFinancialTitlesWithRecords(
    [{ id: "t1", documentNumber: "12345", counterpartyName: "MARINHO NORDESTE", amount: 100, dueDate: "2026-11-12", direction: "entrada", status: "pendente" }],
    [aggregate] as any
  );
  assert.equal(engine.status, "no_match");
});

test("lote4: Baixas/Torre leem a disposição da mesa (liquidado nunca pronto)", () => {
  const records = [record(), record({ id: "r2", description: "PIX OUTRA EMPRESA", amount: 50 })] as any;
  const titles = [
    title({ status: "baixado", balance: 0, paidAmount: 100, settlementDate: "2026-11-10" }),
    title({ id: "t2", documentNumber: "99999", customerName: "OUTRA EMPRESA LTDA", amount: 50, balance: 50 }),
  ] as any;
  const summary = suggestionSummary(records, titles);
  const matches = matchTitlesWithRecords(titles, records);
  // Torre (fallback) e Baixas contam só o baixar da disposição.
  assert.equal(matches.filter((m) => m.suggestedStatus === "pronto_para_baixa").length, summary.settleCount);
  assert.equal(getReadyToSettleMatches(matches).length, summary.settleCount);
  assert.match(matches[0].notes[0], /conferir/);
});

test("lote4: contador conciliados único no servidor (decisão ∪ status ∪ agregado)", async () => {
  const records = [
    { id: "a", status: "pendente", category: "Manual" },        // decisão ativa
    { id: "b", status: "conciliado", category: "Manual" },      // status (+ decisão)
    { id: "c", status: "ignorado", category: "Trilha de agregados: tarifa_bancaria", description: "TAR PIX QR CODE SAFRAPAY" },
    { id: "d", status: "pendente", category: "Manual" },        // decisão revertida
    { id: "e", status: "pendente", category: "Manual" },
    { id: "f", status: "ignorado", category: "Manual" },
  ];
  const decisions = [
    { financial_record_id: "d", decision_type: "unmatch", decision_sequence: 5 },
    { financial_record_id: "b", decision_type: "manual_match", decision_sequence: 4 },
    { financial_record_id: "a", decision_type: "erp_match", decision_sequence: 3 },
    { financial_record_id: "d", decision_type: "manual_match", decision_sequence: 2 },
  ];
  assert.deepEqual([...activeDecisionRecordIds(decisions)].sort(), ["a", "b"]);
  const db = {
    from: (table: string) => {
      const rows = table === "financial_records" ? records : decisions;
      const builder: any = {
        select: () => builder, eq: () => builder, gte: () => builder,
        lt: () => builder, order: () => builder,
        range: async (from: number, to: number) => ({ data: rows.slice(from, to + 1), error: null }),
      };
      return builder;
    },
  };
  assert.deepEqual(await reconciledCounts(db as any, "org-1"), {
    pending: 2, reconciled: 3, ignored: 1, total: 6,
  });
  // Todas as superfícies Rubi leem o contador único.
  for (const path of [
    "app/api/rubi/transparency/route.ts",
    "lib/rubi-whatsapp-service.ts",
    "lib/rubi-whatsapp-daily-audit.ts",
    "lib/rubi-execution/supabase-port.ts",
  ]) {
    assert.match(readFileSync(path, "utf8"), /reconciledCounts/, path);
  }
});

test("lote4: trilha Entradas separa títulos de lançamentos ERP", () => {
  const tab = readFileSync("app/components/finance/conciliacao/tab-unmatched.tsx", "utf8");
  assert.doesNotMatch(tab, /omieRecords\.length \+ titles\.length/);
  assert.match(tab, /títulos · .*lançamentos ERP/);
  assert.match(tab, /Exatos prontos/);
});
