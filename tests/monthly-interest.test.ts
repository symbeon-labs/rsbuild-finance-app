import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  summarizeMonthlyInterest,
  interestMonthIntent,
  currentMonthInterestLine,
  monthlyInterestLabel,
  type MonthlyInterestTitle
} from "../lib/monthly-interest";

const settled = (overrides: Partial<MonthlyInterestTitle> = {}): MonthlyInterestTitle => ({
  category: "Venda de Mercadorias",
  status: "baixado",
  amount: 1000,
  dueDate: "2026-11-10",
  settlementDate: "2026-11-20",
  interest: 25,
  fine: 20,
  discount: 0,
  ...overrides
});

test("mês é o do pagamento, com fronteira de mês respeitada", () => {
  const summary = summarizeMonthlyInterest([
    settled({ settlementDate: "2026-11-30", interest: 10 }),
    settled({ settlementDate: "2026-12-01", interest: 30 }),
    // vencimento em outubro, pagamento em novembro: conta em novembro
    settled({ dueDate: "2026-10-31", settlementDate: "2026-11-02", interest: 5 })
  ]);
  assert.deepEqual(summary.received.map((m) => m.month), ["2026-12", "2026-11"]);
  assert.equal(summary.received[1].interest, 15);
  assert.equal(summary.received[1].titleCount, 2);
  assert.equal(summary.received[0].interest, 30);
});

test("recebidos e pagos separados, nunca líquidos", () => {
  const summary = summarizeMonthlyInterest([
    settled({ interest: 40 }),
    settled({ category: "payable", interest: 15 }),
    settled({ category: "payable", interest: 5, amount: 500 })
  ]);
  assert.equal(summary.received[0].interest, 40);
  assert.equal(summary.paid[0].interest, 20);
  assert.equal(summary.paid[0].titleCount, 2);
});

test("presumido fora: aberto e parcial não entram, mesmo com juros", () => {
  const summary = summarizeMonthlyInterest([
    settled({ status: "pendente", settlementDate: undefined, interest: 99 }),
    settled({ status: "parcial", interest: 88 }),
    settled({ status: "cancelado", interest: 77 })
  ]);
  assert.deepEqual(summary.received, []);
  assert.deepEqual(summary.paid, []);
  assert.equal(summary.coverage.received.settled, 0);
});

test("nulo excluído da soma e contado na cobertura; zero é quebra conhecida", () => {
  const summary = summarizeMonthlyInterest([
    settled({ interest: undefined, fine: undefined, discount: undefined }),
    settled({ interest: 0, fine: 0 }),
    settled({ interest: 12 })
  ]);
  assert.equal(summary.coverage.received.settled, 3);
  assert.equal(summary.coverage.received.known, 2);
  assert.equal(summary.received.length, 1);
  assert.equal(summary.received[0].interest, 12);
  assert.equal(summary.received[0].titleCount, 1);
});

test("multa, desconto, principal, % sobre principal e atraso médio", () => {
  const summary = summarizeMonthlyInterest([
    settled({ amount: 1000, interest: 25, fine: 20, discount: 5, dueDate: "2026-11-10", settlementDate: "2026-11-20" }),
    settled({ amount: 3000, interest: 75, fine: 60, discount: 0, dueDate: "2026-11-01", settlementDate: "2026-11-21" })
  ]);
  const month = summary.received[0];
  assert.equal(month.interest, 100);
  assert.equal(month.fine, 80);
  assert.equal(month.discount, 5);
  assert.equal(month.principal, 4000);
  assert.equal(month.interestPct, 2.5);
  assert.equal(month.avgLateDays, 15);
});

test("clique no mês monta intenção Com juros + período, inclusive fevereiro", () => {
  assert.deepEqual(interestMonthIntent("2026-11"), {
    interest: true, dateFrom: "2026-11-01", dateTo: "2026-11-30"
  });
  assert.deepEqual(interestMonthIntent("2028-02"), {
    interest: true, dateFrom: "2028-02-01", dateTo: "2028-02-29"
  });
  assert.equal(monthlyInterestLabel("2026-11"), "nov/2026");
});

test("linha do operacional: só mês corrente e só quando há valor", () => {
  const now = new Date(2026, 11, 29); // 29/12/2026 local
  assert.equal(currentMonthInterestLine([settled()], now), null); // novembro não é o mês
  const line = currentMonthInterestLine([
    settled({ settlementDate: "2026-12-10", interest: 42.5 }),
    settled({ category: "payable", settlementDate: "2026-12-12", interest: 7 })
  ], now);
  assert.equal(line?.month, "2026-12");
  assert.equal(line?.received, 42.5);
  assert.equal(line?.paid, 7);
  assert.equal(line?.intent.dateFrom, "2026-12-01");
});

test("fiação: painel sóbrio na mesa, sem Torre, clique filtra Com juros + período", () => {
  const panel = readFileSync("app/components/finance/conciliacao/monthly-interest-panel.tsx", "utf8");
  assert.match(panel, /Juros por mês/);
  assert.match(panel, /Juros recebidos no mês/);
  assert.match(panel, /summarizeMonthlyInterest/);
  assert.match(panel, /interestMonthIntent/);
  assert.match(panel, /data do movimento/); // ressalva de recorte rotulada
  assert.match(panel, /Quebra conhecida em/);

  const view = readFileSync("app/components/finance/conciliacao-view.tsx", "utf8");
  assert.match(view, /MonthlyInterestPanel/);
  assert.match(view, /setInterestFilter\(true\)/);
  assert.match(view, /setDateFromFilter\(intent\.dateFrom\)/);

  // Fora da Torre/Controladoria e sem linha duplicada nos atalhos.
  const controladoria = readFileSync("app/components/executive/torre-controle/tab-controladoria.tsx", "utf8");
  assert.doesNotMatch(controladoria, /Juros por mês/);
  const shortcuts = readFileSync("app/components/executive/operational-shortcuts-view.tsx", "utf8");
  assert.doesNotMatch(shortcuts, /Juros recebidos no mês/);
});

test("juros conhecido sem data de baixa: fora da série, contado e somado", () => {
  // Forma QA 2026-12-29: 82 títulos com juros real e settlement_date nula
  // geraram painel vazio dizendo "nenhum juros conhecido".
  const summary = summarizeMonthlyInterest([
    settled({ settlementDate: undefined, interest: 25.25 }),
    settled({ settlementDate: undefined, interest: 16.94 }),
    settled({ category: "payable", settlementDate: undefined, interest: 57.48 })
  ]);
  assert.deepEqual(summary.received, []);
  assert.deepEqual(summary.paid, []);
  assert.equal(summary.coverage.received.interestWithoutDate, 2);
  assert.equal(summary.coverage.received.interestWithoutDateTotal, 42.19);
  assert.equal(summary.coverage.paid.interestWithoutDate, 1);
  assert.equal(summary.coverage.paid.interestWithoutDateTotal, 57.48);
  const panel = readFileSync("app/components/finance/conciliacao/monthly-interest-panel.tsx", "utf8");
  assert.match(panel, /sem data de baixa/);
  assert.match(panel, /ressincronizar o histórico/);
});
