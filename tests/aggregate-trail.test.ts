import assert from "node:assert/strict";
import test from "node:test";
import {
  aggregatePattern,
  groupAggregates,
  isAcknowledgedAggregate
} from "../lib/aggregate-trail";
import { suggestionSummary } from "../lib/reconciliation-candidates";

const rec = (id: string, description: string, amount: number, extra: object = {}) => ({
  id,
  description,
  amount,
  direction: amount >= 0 ? "entrada" : "saída",
  date: "2026-11-10",
  bankName: "Safra",
  status: "pendente",
  category: "Não classificado",
  ...extra
});

test("agrupa agregados por natureza, padrão, direção e banco", () => {
  const groups = groupAggregates([
    rec("1", "TAR PIX QR CODE SAFRAPAY", -0.5),
    rec("2", "TAR PIX QR CODE SAFRAPAY", -1.25, { date: "2026-11-12" }),
    rec("3", "RESUMO VENDAS CARTAO CRED SAFRAPAY MASTER 01.01.01/01-01", 1000),
    rec("4", "RESUMO VENDAS CARTAO CRED SAFRAPAY MASTER 02.02.02/02-02", 2000),
    rec("5", "PAGAMENTO DE BOLETO DDA", -5000),
    rec("6", "PIX RECEBIDO CLIENTE", 300)
  ] as any);
  assert.equal(groups.length, 3);
  const tarifa = groups.find((g) => g.nature === "tarifa_bancaria")!;
  assert.equal(tarifa.count, 2);
  assert.equal(tarifa.total, 1.75);
  assert.equal(tarifa.maxDate, "2026-11-12");
  const cartao = groups.find((g) => g.nature === "resumo_cartao")!;
  assert.equal(cartao.count, 2);
  assert.equal(cartao.total, 3000);
  assert.match(cartao.nextEvidence, /adquirente/);
});

test("padrão remove datas e números variáveis", () => {
  assert.equal(
    aggregatePattern("BOLETOS RECEBIDOS 05/11S"),
    aggregatePattern("BOLETOS RECEBIDOS 06/11S")
  );
});

test("tarifa observada não confere; sem tabela também não", () => {
  const observed = groupAggregates(
    [rec("1", "TAR PIX QR CODE SAFRAPAY", -0.96)] as any,
    [{ institutionCode: "886", operation: "pix_qr_code", feeKind: "observed", feeAmountMinor: null, feePercent: null, feeCapMinor: null }]
  );
  assert.equal(observed[0].feeConference?.state, "observada");
  const semTabela = groupAggregates([rec("1", "TAR/CUSTAS COBRANCA", -9.55)] as any, []);
  assert.equal(semTabela[0].feeConference?.state, "sem_tabela");
});

test("tarifa fixa contratada confere e diverge por cobrança", () => {
  const schedule = [{ institutionCode: "886", operation: "pix_qr_code", feeKind: "fixed" as const, feeAmountMinor: 15, feePercent: null, feeCapMinor: null, source: "contract" as const }];
  const ok = groupAggregates([rec("1", "TAR PIX QR CODE SAFRAPAY", -0.15)] as any, schedule);
  assert.equal(ok[0].feeConference?.state, "confere");
  const bad = groupAggregates(
    [rec("1", "TAR PIX QR CODE SAFRAPAY", -0.15), rec("2", "TAR PIX QR CODE SAFRAPAY", -0.2)] as any,
    schedule
  );
  assert.equal(bad[0].feeConference?.state, "diverge");
  assert.equal((bad[0].feeConference as any).divergentCount, 1);
});

const safraPayPercent = (source: "contract" | "observed") => [
  {
    institutionCode: "886",
    operation: "pix_qr_code",
    feeKind: "percent" as const,
    feeAmountMinor: null,
    feePercent: 1,
    feeCapMinor: null,
    source
  }
];

test("percentual observado não confere; contratado confere sobre créditos PIX SafraPay", () => {
  const fees = [
    rec("f1", "TAR PIX QR CODE SAFRAPAY", -1),
    rec("f2", "TAR PIX QR CODE SAFRAPAY", -2, { date: "2026-11-11" })
  ] as any;
  const all = [
    ...fees,
    rec("b1", "PIX RECEBIDO SAFRAPAY LOJA", 100),
    rec("b2", "PIX RECEBIDO SAFRAPAY LOJA", 200, { date: "2026-11-11" }),
    // Fora da base: outro banco e fora do período das tarifas.
    rec("b3", "PIX RECEBIDO SAFRAPAY LOJA", 999, { bankName: "Itaú" }),
    rec("b4", "PIX RECEBIDO SAFRAPAY LOJA", 999, { date: "2026-11-20" })
  ] as any;
  const observed = groupAggregates(fees, safraPayPercent("observed"), all);
  assert.equal(observed[0].feeConference?.state, "observada");
  const contractedGroup = groupAggregates(fees, safraPayPercent("contract"), all);
  assert.equal(contractedGroup[0].feeConference?.state, "confere");
  const conference = contractedGroup[0].feeConference as any;
  assert.equal(conference.contractedPercent, 1);
  assert.equal(conference.expectedMinor, 300);
  assert.equal(conference.chargedMinor, 300);
  assert.equal(conference.baseCount, 2);
});

test("percentual contratado sinaliza divergência com diferença em centavos", () => {
  const fees = [rec("f1", "TAR PIX QR CODE SAFRAPAY", -1.5)] as any;
  const all = [...fees, rec("b1", "PIX RECEBIDO SAFRAPAY LOJA", 100)] as any;
  const groups = groupAggregates(fees, safraPayPercent("contract"), all);
  assert.equal(groups[0].feeConference?.state, "diverge");
  assert.equal((groups[0].feeConference as any).differenceMinor, 50);
  assert.match(groups[0].feeConference!.label, /DIVERGE/);
});

test("percentual contratado sem crédito base não confere nem estima", () => {
  const fees = [rec("f1", "TAR PIX QR CODE SAFRAPAY", -1)] as any;
  const groups = groupAggregates(fees, safraPayPercent("contract"), fees);
  assert.equal(groups[0].feeConference?.state, "percentual_sem_base");
});

test("transferência interna não é decidível pelo grupo", () => {
  const groups = groupAggregates(
    [rec("1", "TRANSFERENCIA ENTRE CONTAS", -1000)] as any
  );
  assert.equal(groups[0].decidableHere, false);
});

test("grupo reconhecido é identificado para reabertura", () => {
  assert.equal(
    isAcknowledgedAggregate(
      rec("1", "TAR PIX QR CODE SAFRAPAY", -1, {
        status: "ignorado",
        category: "Trilha de agregados: tarifa_bancaria"
      }) as any
    ),
    true
  );
  assert.equal(isAcknowledgedAggregate(rec("1", "TAR PIX QR CODE SAFRAPAY", -1) as any), false);
});

test("agregado não entra em sugestão nem pronto título a título", () => {
  const summary = suggestionSummary(
    [rec("1", "RESUMO VENDAS CARTAO CRED SAFRAPAY MASTER", 1000)] as any,
    [{ id: "t1", documentNumber: "1", customerName: "SAFRAPAY", amount: 1000, dueDate: "2026-11-10", status: "pendente", category: "receivable" }] as any
  );
  assert.equal(summary.suggestedCount, 0);
  assert.equal(summary.readyCount, 0);
});
