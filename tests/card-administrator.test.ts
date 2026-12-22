import assert from "node:assert/strict";
import test from "node:test";
import { administratorTrail, groupAggregates } from "../lib/aggregate-trail";
import {
  accountNatureBinding,
  bindAdministratorToOmieAccount,
  identifyCardAdministrator
} from "../lib/card-administrator";
import { classifyMovementNature } from "../lib/movement-nature";
import { crosswalkBankAccounts, mapCheckingAccounts } from "../lib/omie/read-only-report";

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

test("resumo e tarifa amarram na administradora; PIX SafraPay não", () => {
  assert.deepEqual(
    identifyCardAdministrator("RESUMO VENDAS CARTAO CRED SAFRAPAY MASTER 01.01.01/01-01"),
    { id: "safrapay", name: "SafraPay", institutionCode: "886", via: "resumo_vendas" }
  );
  assert.equal(identifyCardAdministrator("TAR PIX QR CODE SAFRAPAY")?.via, "tarifa");
  assert.equal(identifyCardAdministrator("RECEBIMENTO REDE")?.id, "rede");
  assert.equal(identifyCardAdministrator("RECEBIMENTO REDE")?.institutionCode, null);
  // PIX de cliente citando SafraPay casa título a título, não é administradora.
  assert.equal(identifyCardAdministrator("PIX RECEBIDO SAFRAPAY ACAILANDIA"), null);
  // Tarifa de conta do Banco Safra não vira administradora.
  assert.equal(identifyCardAdministrator("TARIFA PACOTE SERVICOS SAFRA"), null);
  assert.equal(classifyMovementNature("RESUMO VENDAS SAFRAPAY VISA"), "resumo_cartao");
  assert.equal(classifyMovementNature("TAXA SAFRAPAY MAQUININHA"), "tarifa_bancaria");
});

test("natureza define a amarração: administradora por resumo, caixinha/adiantamento sem par", () => {
  assert.equal(accountNatureBinding("card_admin").binding, "resumo_administradora");
  assert.equal(accountNatureBinding("card_admin").bankPairExpected, false);
  for (const nature of ["cashbox", "advance", "credit_book"] as const) {
    const binding = accountNatureBinding(nature);
    assert.equal(binding.binding, "sem_par_bancario", nature);
    assert.equal(binding.bankPairExpected, false, nature);
    assert.match(binding.reason, /Sem par bancário por natureza/);
  }
  assert.equal(accountNatureBinding("bank").bankPairExpected, true);
});

test("vínculo só aceita conta AC ativa; conta corrente/caixinha com nome parecido não vira par", () => {
  const admin = { id: "safrapay", name: "SafraPay", institutionCode: "886" };
  const accounts = [
    { code: 1, description: "SafraPay Crédito", bankCode: "886", nature: "card_admin" as const },
    { code: 2, description: "SafraPay conta corrente", bankCode: "886", nature: "bank" as const },
    { code: 3, description: "Caixinha SafraPay", bankCode: "886", nature: "cashbox" as const },
    { code: 4, description: "Adiantamento SafraPay", bankCode: "886", nature: "advance" as const }
  ];
  const bound = bindAdministratorToOmieAccount(admin, accounts);
  assert.equal(bound.state, "vinculada");
  assert.equal(bound.state === "vinculada" && bound.accountCode, 1);

  // Sem AC: sinaliza cadastro por natureza, nunca inventa conta corrente.
  const missing = bindAdministratorToOmieAccount(admin, accounts.slice(1));
  assert.equal(missing.state, "sem_cadastro");
  assert.match(missing.label, /não como conta corrente/);

  const ambiguous = bindAdministratorToOmieAccount(admin, [
    ...accounts,
    { code: 5, description: "SafraPay Débito", bankCode: "886", nature: "card_admin" as const }
  ]);
  assert.equal(ambiguous.state, "ambigua");

  const inactiveOnly = bindAdministratorToOmieAccount(admin, [
    { code: 1, description: "SafraPay Crédito", bankCode: "886", nature: "card_admin" as const, inactive: true }
  ]);
  assert.equal(inactiveOnly.state, "sem_cadastro");
});

test("grupo de administradora agrupa pela administradora, não pelo extrato de destino", () => {
  const groups = groupAggregates([
    rec("1", "RESUMO VENDAS CARTAO CRED SAFRAPAY MASTER 01.01.01/01-01", 1000),
    rec("2", "RESUMO VENDAS CARTAO CRED SAFRAPAY MASTER 02.02.02/02-02", 2000, {
      bankName: "Itaú"
    }),
    rec("3", "TAR PIX QR CODE SAFRAPAY", -0.5, { bankName: "Itaú" })
  ] as any);
  const resumo = groups.find((g) => g.nature === "resumo_cartao")!;
  assert.equal(resumo.count, 2);
  assert.equal(resumo.total, 3000);
  assert.equal(resumo.administrator?.id, "safrapay");
  assert.deepEqual(resumo.statementBankLabels, ["Safra", "Itaú"]);
  const tarifa = groups.find((g) => g.nature === "tarifa_bancaria")!;
  assert.equal(tarifa.administrator?.via, "tarifa");
});

test("trilha da administradora junta resumo + tarifa e nunca declara conciliado", () => {
  const observed = [
    {
      institutionCode: "886",
      operation: "pix_qr_code",
      feeKind: "observed" as const,
      feeAmountMinor: null,
      feePercent: null,
      feeCapMinor: null
    }
  ];
  const accounts = [
    { code: 3, description: "SafraPay Crédito", bankCode: "886", nature: "card_admin" as const }
  ];
  const [trail] = administratorTrail(
    [
      rec("1", "RESUMO VENDAS CARTAO CRED SAFRAPAY MASTER", 1000),
      rec("2", "RESUMO VENDAS CARTAO DEB SAFRAPAY VISA", 500, { bankName: "Itaú" }),
      rec("3", "TAR PIX QR CODE SAFRAPAY", -0.96)
    ] as any,
    observed,
    accounts
  );
  assert.equal(trail.summaryCount, 2);
  assert.equal(trail.summaryTotal, 1500);
  assert.equal(trail.feeCount, 1);
  assert.equal(trail.feeTotal, 0.96);
  assert.deepEqual(trail.statementBankLabels, ["Safra", "Itaú"]);
  assert.equal(trail.binding?.state, "vinculada");
  // Taxa observed não confere e resumo aguarda liquidação: estado honesto.
  assert.equal(trail.conferenceState, "aguardando_liquidacao");
  assert.match(trail.conferenceLabel, /aguardando liquidação/);
  assert.match(trail.conferenceLabel, /tarifa ainda não conferida/);
  assert.equal(trail.feeConference?.state, "observada");

  const [feeOnly] = administratorTrail(
    [rec("1", "TAR PIX QR CODE SAFRAPAY", -0.96)] as any,
    observed
  );
  assert.equal(feeOnly.conferenceState, "aguardando_taxa_contratada");
  assert.equal(feeOnly.binding, null);
});

test("contas Omie: AC amarra por resumo, CX/AD sem par mesmo com banco/conta preenchidos", () => {
  const accounts = mapCheckingAccounts({
    ListarContasCorrentes: [
      { nCodCC: 1, descricao: "Caixinha Ana", codigo_banco: "341", codigo_agencia: "0001", numero_conta_corrente: "12345-6", tipo_conta_corrente: "CX", inativo: "N" },
      { nCodCC: 2, descricao: "Adiantamento ao Fornecedor", codigo_banco: "341", codigo_agencia: "0001", numero_conta_corrente: "12345-6", tipo_conta_corrente: "AD", inativo: "N" },
      { nCodCC: 3, descricao: "SafraPay Crédito", codigo_banco: "886", numero_conta_corrente: "99999-9", tipo_conta_corrente: "AC", inativo: "N" },
      { nCodCC: 4, descricao: "Itaú", codigo_banco: "341", codigo_agencia: "7421", numero_conta_corrente: "99656-7", tipo_conta_corrente: "CC", inativo: "N" }
    ]
  });
  const byCode = new Map(accounts.map((a) => [a.code, a]));
  assert.equal(byCode.get(3)?.administrator?.id, "safrapay");
  assert.equal(byCode.get(3)?.institutionLabel, "SafraPay (886)");
  assert.equal(byCode.get(3)?.binding.binding, "resumo_administradora");
  assert.equal(byCode.get(1)?.binding.binding, "sem_par_bancario");
  assert.equal(byCode.get(2)?.binding.binding, "sem_par_bancario");
  assert.equal(byCode.get(1)?.administrator, null);

  // Mesmo número de conta no RSBUILD não força cruzamento de CX/AD/AC.
  const crosswalk = crosswalkBankAccounts(accounts, [
    {
      id: "x",
      name: "Itaú 123456",
      institution: "Itaú",
      bankCode: "341",
      branchId: "0001",
      accountNumber: "123456",
      isActive: true
    }
  ]);
  assert.deepEqual(crosswalk.outsideCrosswalk.map((a) => a.code), [1, 2, 3]);
  assert.deepEqual(crosswalk.onlyOmie.map((a) => a.code), [4]);
  assert.equal(crosswalk.matched.length, 0);
});
