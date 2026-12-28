import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  batchFlowCounters,
  selectedInScopeCount,
  selectionScopeText
} from "../lib/batch-reconciliation-selection";
import { exactReadyCounts, exactReadyDispositions } from "../lib/batch-match-plan";
import { auditDetailSummary } from "../lib/audit-presentation";
import type { FinancialRecord } from "../lib/finance";
import type { ReceivableTitle } from "../lib/reconciliation";

const record = (id: string, amount: number, description = "PIX RECEBIDO CLIENTE"): FinancialRecord => ({
  id, date: "2026-12-10", description, amount,
  direction: amount >= 0 ? "entrada" : "saída",
  category: "receita", source: "Safra", status: "pendente"
});
const title = (id: string, amount: number, status: ReceivableTitle["status"]): ReceivableTitle => ({
  id, documentNumber: `DOC-${id}`, customerName: `Cliente ${id}`, amount,
  dueDate: "2026-12-10", status, balance: status === "baixado" ? 0 : amount,
  paidAmount: status === "baixado" ? amount : undefined
});
const cand = (t: ReceivableTitle, confidence = "exato") => ({ title: t, confidence, amountDifference: 0 });

test("seleção: cabeçalho 0 e texto coerente — recorte do lote não é seleção", () => {
  // Cenário da tela: 18 filtradas, nenhuma selecionada. O escopo do lote
  // é 18, mas selecionadas é 0 nos dois lugares.
  const filtered = Array.from({ length: 18 }, (_, i) => record(`r${i}`, 100));
  assert.equal(selectedInScopeCount(filtered, []), 0);
  const counters = batchFlowCounters({
    period: 18, pending: 18, filtered: 18,
    selectedInScope: selectedInScopeCount(filtered, []), selectedTotal: 0
  });
  assert.equal(counters.selectedTotal, 0);
  assert.equal(counters.scope, 18); // lote cobre o recorte, sem chamar de seleção
  assert.equal(selectionScopeText(counters), "0 selecionada(s) neste recorte, de 18 filtrada(s)");

  // Mesmo se um chamador passar o escopo do lote como selectedInScope,
  // a fonte única corrige pela seleção real.
  const incoerente = batchFlowCounters({
    period: 18, pending: 18, filtered: 18, selectedInScope: 18, selectedTotal: 0
  });
  assert.equal(incoerente.selectedInScope, 0);
  assert.match(selectionScopeText(incoerente), /^0 selecionada\(s\)/);
  assert.match(selectionScopeText({ filtered: 18, selectedInScope: 18, selectedTotal: 0 }), /^0 selecionada\(s\)/);
});

test("seleção real: dentro e fora do recorte sem inflar o total", () => {
  const filtered = Array.from({ length: 18 }, (_, i) => record(`r${i}`, 100));
  const selected = ["r1", "r2", "fora-1", "r2"]; // duplicado não conta duas vezes
  assert.equal(selectedInScopeCount(filtered, selected), 2);
  const counters = batchFlowCounters({
    period: 30, pending: 25, filtered: 18,
    selectedInScope: selectedInScopeCount(filtered, selected), selectedTotal: 3
  });
  assert.equal(counters.scope, 2);
  assert.equal(
    selectionScopeText(counters),
    "2 selecionada(s) neste recorte, de 18 filtrada(s) · 1 fora do recorte não entra(m) no lote"
  );
});

test("exatos: título conta as linhas seladas — duplicado vira revisar, não conferir", () => {
  // 11 linhas com valor exato contra título liquidado, mas duas apontam
  // para o mesmo título: só 10 são conferência pronta.
  const records = Array.from({ length: 11 }, (_, i) => record(`r${i}`, 100));
  const shared = title("t-shared", 100, "baixado");
  const map = new Map(records.map((r, i) => [
    r.id,
    [cand(i < 2 ? shared : title(`t${i}`, 100, "baixado"))]
  ]));
  const dispositions = exactReadyDispositions(records, map);
  const counts = exactReadyCounts(dispositions);
  assert.deepEqual(counts, { conferir: 10, baixar: 0, total: 10 });
  assert.equal(dispositions.get("r0"), "conferir");
  assert.equal(dispositions.has("r1"), false); // selo "Exato · revisar" na tela

  // Confiança não exata e agregado também não inflam o título.
  const extra = [
    record("aprox", 100),
    record("agg", -0.15, "TAR PIX QR CODE SAFRAPAY"),
    record("baixa", 200)
  ];
  const extraMap = new Map([
    ["aprox", [cand(title("ta", 100, "baixado"), "aproximado")]],
    ["agg", [cand(title("tg", 0.15, "baixado"))]],
    ["baixa", [cand(title("tb", 200, "pendente"))]]
  ]);
  assert.deepEqual(
    exactReadyCounts(exactReadyDispositions(extra, extraMap)),
    { conferir: 0, baixar: 1, total: 1 }
  );
});

test("tela lê seleção e exatos da fonte única", () => {
  const tab = readFileSync("app/components/finance/conciliacao/tab-unmatched.tsx", "utf8");
  assert.match(tab, /selectedInScope: selectedInScopeCount\(filteredUnmatchedBank, batchSelectedIds\)/);
  assert.doesNotMatch(tab, /selectedInScope: batchScope\.length/);
  assert.match(tab, /exactDispositions\.get\(record\.id\) === "conferir" \? "Exato · conferir"/);
  assert.match(tab, /"Exato · revisar"/);
  assert.match(tab, /Exatos primeiro \(\$\{exactReadyCount\}: \$\{exactConferenceCount\} para conferir/);
});

test("auditoria: falha de decisão grava código+quantidade, fail-safe, sem dado sensível", () => {
  const route = readFileSync("app/api/reconciliation-decisions/route.ts", "utf8");
  assert.match(route, /eventType: "reconciliation\.decision_failed"/);
  assert.match(route, /metadata: \{ code: error\?\.code \?\? "invalid_rpc_response", count: normalized\.length \}/);
  // Fail-safe em volta da auditoria e resposta original preservada depois dela.
  const auditAt = route.indexOf("reconciliation.decision_failed");
  const catchAt = route.indexOf("} catch {", auditAt);
  const responseAt = route.indexOf('error: "decisions_commit_failed"', auditAt);
  assert.ok(auditAt > 0 && catchAt > auditAt && responseAt > catchAt);
  // Nada sensível no evento: sem contraparte, justificativa ou ids do payload.
  const eventBlock = route.slice(route.indexOf("await recordAuditEvent({", auditAt), catchAt);
  assert.doesNotMatch(eventBlock, /counterpart|justification|financialRecordId|erpMovementId|actorEmail/);
  // Leitura legível na trilha: código e quantidade aparecem.
  assert.equal(
    auditDetailSummary("reconciliation.decision_failed", { code: "23505", count: 11 }),
    "Código: 23505 · 11 registros"
  );
});
