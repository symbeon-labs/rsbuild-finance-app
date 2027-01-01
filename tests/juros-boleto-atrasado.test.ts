import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  candidateInterest,
  checkComposition,
  compositionLabel,
  explainInterest,
} from "../lib/settlement-composition";
import { matchMemory, titleComparisonAmount } from "../lib/match-memory";
import { buildTitleCandidates } from "../lib/reconciliation-candidates";
import { buildBankAllocationRequest, canUseTransactionalBankAllocation } from "../lib/title-settlement";
import { fetchSettlementBreakdowns } from "../lib/omie/title-sync";
import type { FinancialRecord } from "../lib/finance";
import type { ReceivableTitle } from "../lib/reconciliation";

const CREDENTIALS = { appKey: "k", appSecret: "s" } as never;
const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

const settledTitle: ReceivableTitle = {
  id: "t1", documentNumber: "123", customerName: "CLIENTE TESTE LTDA",
  amount: 1000, dueDate: "2026-11-10", settlementDate: "2026-11-20",
  paidAmount: 1030, balance: 0, interest: 25, fine: 5, discount: 0,
  status: "baixado",
};
const bank = (amount: number): FinancialRecord => ({
  id: "b1", date: "2026-11-20", description: "BOLETO PAGO CLIENTE TESTE LTDA",
  amount, direction: "entrada", status: "pendente",
} as FinancialRecord);

test("exato com juros liquidado: composição é o valor comparável e confere", () => {
  assert.equal(titleComparisonAmount(settledTitle), 1030);
  const candidates = buildTitleCandidates([bank(1030)], [settledTitle]);
  const [candidate] = candidates.get("b1") ?? [];
  assert.equal(candidate?.confidence, "exato");
  assert.match(candidate?.notes[0] ?? "", /Exato com juros · conferir/);
  assert.match(matchMemory(bank(1030), settledTitle), /exato com juros/);
  assert.deepEqual(
    candidateInterest({ bankAmount: 1030, principal: 1000, settled: true, interest: 25, fine: 5 }),
    { interest: 25, source: "omie" }
  );
});

test("aberto pago atrasado: juros presumido rotulado, nunca da Omie", () => {
  const open: ReceivableTitle = {
    ...settledTitle, status: "pendente", balance: 1000, paidAmount: 0,
    interest: undefined, fine: undefined, settlementDate: undefined,
  };
  const explanation = explainInterest({ bankAmount: 1030, principal: 1000, settled: false });
  assert.deepEqual(explanation, { kind: "presumed", interest: 30, total: 1030 });
  assert.match(
    compositionLabel({ principal: 1000, interest: 30, source: "presumed" }),
    /juros presumido — confirmar/
  );
  const candidates = buildTitleCandidates([bank(1030)], [open]);
  assert.match(candidates.get("b1")?.[0]?.notes[0] ?? "", /Juros presumido/);
  // Baixa: composição fecha, status exato (sem alçada de divergente) e
  // juros viaja para persistir/retorno.
  const record = { ...bank(1030), id: "11111111-1111-4111-8111-111111111111" };
  const title = { ...open, id: "22222222-2222-4222-8222-222222222222" };
  assert.equal(canUseTransactionalBankAllocation(title, record), true);
  const request = buildBankAllocationRequest(title, record);
  assert.equal(request.status, "exact");
  assert.equal(request.interestMinor, 3000);
});

test("juros divergente: banco ≠ composição não explica e não vira exato", () => {
  const explanation = explainInterest({
    bankAmount: 1050, principal: 1000, settled: true, interest: 25, fine: 5,
  });
  assert.equal(explanation.kind, "none");
  const check = checkComposition(
    { principal: 1000, interest: 25, fine: 5, discount: 0 }, 1050
  );
  assert.equal(check.closes, false);
  assert.equal(check.unexplained, 20);
});

test("desconto fecha a composição e banco menor nunca vira juros", () => {
  const check = checkComposition(
    { principal: 1000, interest: 0, fine: 0, discount: 40 }, 960
  );
  assert.equal(check.closes, true);
  assert.equal(
    explainInterest({ bankAmount: 960, principal: 1000, settled: false }).kind,
    "none"
  );
});

test("dupla contagem: pago já é o total, composição fecha uma vez só", () => {
  // valor_pago = recebido total (principal + juros). Somar juros de novo
  // sobre ele divergiria; a checagem fecha com a composição uma única vez.
  const check = checkComposition(
    { principal: 1000, interest: 30, fine: 0, discount: 0 }, 1030
  );
  assert.equal(check.closes, true);
  assert.equal(titleComparisonAmount(settledTitle), 1030);
});

test("extração: quebra da baixa vem de ListarMovimentos detalhes", async () => {
  const calls: string[] = [];
  const fetchImpl = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { call: string; param: Array<Record<string, unknown>> };
    calls.push(body.call);
    assert.equal(body.param[0].cNatureza, "R");
    return jsonResponse({
      nTotPaginas: 1,
      movimentos: [
        { detalhes: { nCodTitulo: 9001, cNatureza: "R", nJuros: 25, nMulta: 5, nDesconto: 0, nValorMovCC: 1030 } },
        { detalhes: { nCodTitulo: 9002, cNatureza: "P", nJuros: 99, nValorMovCC: 99 } },
      ],
    });
  };
  const { byTitle, complete } = await fetchSettlementBreakdowns(
    CREDENTIALS, "receivable", { de: "01/11/2026", ate: "30/11/2026" }, fetchImpl as never
  );
  assert.deepEqual(calls, ["ListarMovimentos"]);
  assert.equal(complete, true);
  assert.deepEqual(byTitle.get(9001), {
    interestMinor: 2500, fineMinor: 500, discountMinor: 0,
    receivedMinor: 103000, summaryPaidMinor: 0, settlementDate: null,
    hasComponents: true, movements: 1,
  });
  assert.equal(byTitle.has(9002), false);
});

test("fiação: loader, filtro Com juros, rota e migration da composição", () => {
  const titlesRoute = readFileSync("app/api/titles/route.ts", "utf8");
  assert.match(titlesRoute, /settlement_interest_minor/);
  const tab = readFileSync("app/components/finance/conciliacao/tab-unmatched.tsx", "utf8");
  assert.match(tab, /Com juros/);
  assert.match(tab, /de juros/);
  const hook = readFileSync("app/components/finance/conciliacao/use-conciliacao.ts", "utf8");
  assert.match(hook, /interestFilter/);
  const confirm = readFileSync("app/api/reconciliation/bank-suggestions/confirm/route.ts", "utf8");
  assert.match(confirm, /p_interest_minor:interestMinor/);
  const migration = readFileSync(
    "supabase/migrations/20270110000000_baixa_juros_boleto_atrasado.sql", "utf8"
  );
  assert.match(migration, /settlement_composition_mismatch/);
  assert.match(migration, /settlement_interest_minor = coalesce/);
});

test("juros presumido exige pagamento depois do vencimento", () => {
  assert.equal(explainInterest({ bankAmount: 105, principal: 100, settled: false, dueDate: "2026-11-30", recordDate: "2026-11-29" }).kind, "none");
  assert.equal(explainInterest({ bankAmount: 105, principal: 100, settled: false, dueDate: "2026-11-30", recordDate: "2026-12-02" }).kind, "presumed");
});
