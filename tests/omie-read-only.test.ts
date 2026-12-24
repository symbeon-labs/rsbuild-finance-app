import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { executeOmieCall } from "../lib/omie/read-only-client";
import {
  OMIE_MAX_REGISTROS_POR_PAGINA,
  OMIE_MAX_TITLE_PAGES,
  OMIE_READ_ENDPOINTS,
  OMIE_READ_ONLY_ALLOWLIST,
  OMIE_TITLE_PAGE_SIZE,
  OmieClientError,
  assertAllowlistIsStrictlyReadOnly,
  assertOmieReadOnlyCall,
  buildOmieMonthPeriod,
  buildTitleListParam,
  containsSecret,
  readOmieEnvCredentials,
  type OmieEnvCredentials,
} from "../lib/omie/read-only-policy";
import {
  connectionView,
  crosswalkBankAccounts,
  mapCheckingAccounts,
  summarizeTitles,
  type OmieAccountView,
  type RsbuildBankAccountView,
} from "../lib/omie/read-only-report";
import { fetchOmieConnection, fetchOmieMonthTitles, runOmieSmoke } from "../lib/omie/read-only-service";
import { buildListReceivableTitlesParam } from "../lib/omie-client";
import { isOmieApiSyncEnabledForSlug, isOmieProductionReadOnlySlug } from "../lib/workspace-module-access";

const ROOT = process.cwd();
const KEY = "1234567890";
const SECRET = "super-secret-value";
const CREDENTIALS: OmieEnvCredentials = { appKey: KEY, appSecret: SECRET };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function account(partial: Partial<OmieAccountView> & Pick<OmieAccountView, "code" | "description">): OmieAccountView {
  return {
    bankCode: "",
    bankName: "",
    institutionLabel: "Não informado",
    branch: "",
    accountNumber: "",
    inactive: false,
    typeCode: "CC",
    typeLabel: "Conta corrente",
    nature: "bank",
    natureLabel: "Contas bancárias e de pagamento",
    natureOrder: 0,
    bankDetailsApplicable: true,
    statementReconciliable: true,
    crosswalkEligible: true,
    binding: {
      nature: "bank",
      binding: "extrato_bancario",
      bankPairExpected: true,
      reason: "Conciliável por extrato bancário.",
      nextEvidence: "Extrato OFX da conta",
    },
    administrator: null,
    ...partial,
  };
}

function rsbuild(partial: Partial<RsbuildBankAccountView> & Pick<RsbuildBankAccountView, "id" | "name">): RsbuildBankAccountView {
  return {
    institution: null,
    bankCode: null,
    branchId: null,
    accountNumber: null,
    isActive: true,
    ...partial,
  };
}

test("allowlist aceita só as leituras previstas e recusa escrita ou métodos de fora", () => {
  assertAllowlistIsStrictlyReadOnly();
  for (const entry of OMIE_READ_ONLY_ALLOWLIST) {
    assert.doesNotThrow(() => assertOmieReadOnlyCall(entry.path, entry.call));
  }
  for (const endpoint of Object.values(OMIE_READ_ENDPOINTS)) {
    assert.equal(
      OMIE_READ_ONLY_ALLOWLIST.some((entry) => entry.path === endpoint.path && entry.call === endpoint.call),
      true
    );
  }

  const rejected = [
    "IncluirContaPagar",
    "AlterarContaPagar",
    "ExcluirContaReceber",
    "UpsertContaPagar",
    "LancarRecebimento",
    "BaixarContaPagar",
    "CancelarContaReceber",
    "ListarClientes",
    "ConsultarEmpresa",
  ];
  for (const call of rejected) {
    assert.throws(() => assertOmieReadOnlyCall("financas/contapagar", call), (error: unknown) => {
      assert.equal((error as { code?: string }).code, "omie_call_not_allowed");
      return true;
    });
  }
  assert.throws(() => assertOmieReadOnlyCall("financas/contapagar", "ListarEmpresas"));
});

test("chamada fora da allowlist não chega à rede", async () => {
  let called = 0;
  await assert.rejects(
    () => executeOmieCall({
      credentials: CREDENTIALS,
      path: "financas/contapagar",
      call: "IncluirContaPagar",
      param: [{ codigo_lancamento_integracao: "nao-enviar" }],
      fetchImpl: async () => {
        called += 1;
        return jsonResponse({});
      },
    }),
    (error: unknown) => {
      assert.equal((error as { code?: string }).code, "omie_call_not_allowed");
      assert.equal((error as Error).message.includes(SECRET), false);
      return true;
    }
  );
  assert.equal(called, 0);
});

test("ListarResumo legado continua permitido", async () => {
  let call = "";
  await executeOmieCall({
    credentials: CREDENTIALS,
    path: "financas/contareceber",
    call: "ListarResumo",
    param: [{ nPagina: 1 }],
    fetchImpl: async (_url, init) => {
      call = String(JSON.parse(String(init.body)).call);
      return jsonResponse({ conta_receber_cadastro: [] });
    },
  });
  assert.equal(call, "ListarResumo");
});

test("período padrão de novembro/2026 e o filtro oficial de inclusão ou alteração", () => {
  const november = buildOmieMonthPeriod(2026, 11);
  assert.deepEqual(
    { de: november.de, ate: november.ate },
    { de: "01/11/2026", ate: "30/11/2026" }
  );
  assert.equal(buildOmieMonthPeriod(2024, 2).ate, "29/02/2024");
  assert.equal(buildOmieMonthPeriod(2026, 2).ate, "28/02/2026");
  assert.throws(() => buildOmieMonthPeriod(2026, 0));
  assert.throws(() => buildOmieMonthPeriod(2026, 13));
  assert.throws(() => buildOmieMonthPeriod(1999, 11));

  const param = buildTitleListParam(november, 1);
  assert.equal(param.pagina, 1);
  assert.equal(param.registros_por_pagina, OMIE_TITLE_PAGE_SIZE);
  assert.ok(param.registros_por_pagina <= OMIE_MAX_REGISTROS_POR_PAGINA);
  assert.equal(param.filtrar_por_data_de, "01/11/2026");
  assert.equal(param.filtrar_por_data_ate, "30/11/2026");
  assert.equal(param.filtrar_apenas_inclusao, "N");
  assert.equal(param.filtrar_apenas_alteracao, "N");
  assert.equal("baixar_documento" in param, false);
  assert.equal("codigo_lancamento_integracao" in param, false);
  assert.throws(() => buildTitleListParam(november, 1, 501));
  assert.ok(OMIE_MAX_TITLE_PAGES * OMIE_TITLE_PAGE_SIZE <= 2500);
});

test("paginação percorre o mês filtrado e para no teto sem puxar o cadastro inteiro", async () => {
  const requests: { call: string; param: Record<string, unknown> }[] = [];
  const fetchImpl = async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { call: string; param: Record<string, unknown>[]; app_secret: string };
    assert.equal(String(url).includes(SECRET), false);
    const param = body.param[0] ?? {};
    requests.push({ call: body.call, param });
    const page = Number(param.pagina);
    if (body.call === "ListarContasPagar") {
      return jsonResponse({
        pagina: page,
        total_de_paginas: page === 1 ? 858 : 858,
        total_de_registros: 85800,
        conta_pagar_cadastro: [{
          codigo_lancamento_omie: page,
          numero_documento: `PG-${page}`,
          data_vencimento: "10/11/2026",
          valor_documento: 10,
          status_titulo: "A VENCER",
        }],
      });
    }
    return jsonResponse({
      pagina: 1,
      total_de_paginas: 1,
      total_de_registros: 1,
      conta_receber_cadastro: [{
        codigo_lancamento_omie: 3,
        numero_documento: "RC-1",
        data_vencimento: "12/11/2026",
        valor_documento: 4.25,
        status_titulo: "RECEBIDO",
      }],
    });
  };

  const report = await fetchOmieMonthTitles(CREDENTIALS, 2026, 11, {
    fetchImpl,
    pauseMs: 0,
    sleep: async () => {},
    maxTitlePages: 2,
  });

  const payablePages = requests.filter((item) => item.call === "ListarContasPagar");
  assert.deepEqual(payablePages.map((item) => item.param.pagina), [1, 2]);
  for (const item of payablePages) {
    assert.equal(item.param.filtrar_por_data_de, "01/11/2026");
    assert.equal(item.param.filtrar_por_data_ate, "30/11/2026");
    assert.equal(item.param.registros_por_pagina, 100);
  }
  assert.equal(requests.some((item) => item.call === "IncluirContaPagar"), false);
  assert.equal(report.payables.truncated, true);
  assert.equal(report.payables.pagesFetched, 2);
  assert.equal(report.payables.reportedTotal, 85800);
  assert.equal(report.payables.count, 2);
  assert.equal(report.receivables.count, 1);
  assert.equal(report.receivables.total, 4.25);
  assert.equal(JSON.stringify(report).includes(SECRET), false);
});

test("erro de limite do Omie espera e não repete falha comum; a mensagem não vaza o segredo", async () => {
  const sleeps: number[] = [];
  let attempts = 0;
  const limited = executeOmieCall({
    credentials: CREDENTIALS,
    path: "geral/empresas",
    call: "ListarEmpresas",
    param: [{ pagina: 1, registros_por_pagina: 50 }],
    maxRetries: 2,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    fetchImpl: async () => {
      attempts += 1;
      if (attempts === 1) {
        return jsonResponse({
          faultstring: `API bloqueada por consumo redundante. Aguarde 2 segundos. ${SECRET}`,
          faultcode: "SOAP-ENV:Client-6",
        }, 429);
      }
      return jsonResponse({ empresas_cadastro: [{ codigo_empresa: 1, razao_social: "Empresa Ficticia" }] });
    },
  });
  const payload = await limited as { empresas_cadastro: unknown[] };
  assert.equal(payload.empresas_cadastro.length, 1);
  assert.deepEqual(sleeps, [2000]);
  assert.equal(attempts, 2);

  let fatalAttempts = 0;
  await assert.rejects(
    () => executeOmieCall({
      credentials: CREDENTIALS,
      path: "geral/empresas",
      call: "ListarEmpresas",
      param: [{}],
      sleep: async () => {},
      fetchImpl: async () => {
        fatalAttempts += 1;
        return jsonResponse({ faultstring: `Chave inválida ${SECRET}`, faultcode: "SOAP-ENV:Client-1" }, 500);
      },
    }),
    (error: unknown) => {
      const message = (error as Error).message;
      assert.equal(message.includes(SECRET), false);
      assert.match(message, /\[redacted\]/);
      return true;
    }
  );
  assert.equal(fatalAttempts, 1);
});

test("espera de limite maior que a rota cabe vira erro imediato, sem dormir 30 segundos", async () => {
  const sleeps: number[] = [];
  let attempts = 0;
  await assert.rejects(
    () => executeOmieCall({
      credentials: CREDENTIALS,
      path: "financas/contapagar",
      call: "ListarContasPagar",
      param: [{ pagina: 1 }],
      maxRateLimitDelayMs: 4_000,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      fetchImpl: async () => {
        attempts += 1;
        return jsonResponse({
          faultstring: "Aguarde 30 segundos para tentar novamente.",
          faultcode: "SOAP-ENV:Client-6",
        }, 429);
      },
    }),
    (error: unknown) => error instanceof OmieClientError && error.code === "omie_rate_limited"
  );
  assert.equal(attempts, 1);
  assert.deepEqual(sleeps, []);
});

test("a leitura do mês para no prazo da rota e devolve o que já carregou", async () => {
  let now = 1_000_000;
  const calls: string[] = [];
  const fetchImpl = async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { call: string; param: { pagina: number }[] };
    calls.push(`${body.call}:${body.param[0]?.pagina}`);
    now += 20_000;
    return jsonResponse({
      pagina: body.param[0]?.pagina,
      total_de_paginas: 10,
      total_de_registros: 1000,
      conta_pagar_cadastro: [{
        codigo_lancamento_omie: now,
        numero_documento: "PG",
        data_vencimento: "10/11/2026",
        valor_documento: 10,
        status_titulo: "A VENCER",
      }],
      conta_receber_cadastro: [{
        codigo_lancamento_omie: now,
        numero_documento: "RC",
        data_vencimento: "10/11/2026",
        valor_documento: 5,
        status_titulo: "A VENCER",
      }],
    });
  };

  const report = await fetchOmieMonthTitles(CREDENTIALS, 2026, 11, {
    fetchImpl,
    pauseMs: 0,
    sleep: async () => {},
    clock: { now: () => now },
    deadlineAt: 1_000_000 + 45_000,
    maxTitlePages: 25,
  });

  assert.deepEqual(calls, ["ListarContasPagar:1", "ListarContasPagar:2"]);
  assert.equal(report.payables.pagesFetched, 2);
  assert.equal(report.payables.truncated, true);
  assert.equal(report.payables.reportedTotal, 1000);
  assert.equal(report.receivables.pagesFetched, 0);
  assert.equal(report.receivables.truncated, true);
  assert.equal(report.receivables.unavailable, "timeout");
  assert.equal(report.payables.unavailable, null);
});

test("lado não lido por limite do Omie não vira total zero", async () => {
  let payablePages = 0;
  const report = await fetchOmieMonthTitles(CREDENTIALS, 2026, 11, {
    pauseMs: 0,
    sleep: async () => {},
    maxRateLimitDelayMs: 4_000,
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { call: string };
      if (body.call === "ListarContasPagar") {
        payablePages += 1;
        return jsonResponse({
          pagina: 1,
          total_de_paginas: 1,
          total_de_registros: 1,
          conta_pagar_cadastro: [{
            codigo_lancamento_omie: 1,
            numero_documento: "PG-1",
            data_vencimento: "10/11/2026",
            valor_documento: 10,
            status_titulo: "A VENCER",
          }],
        });
      }
      return jsonResponse({
        faultstring: "Aguarde 30 segundos para tentar novamente.",
        faultcode: "SOAP-ENV:Client-6",
      }, 429);
    },
  });
  assert.equal(payablePages, 1);
  assert.equal(report.payables.count, 1);
  assert.equal(report.payables.unavailable, null);
  assert.equal(report.receivables.unavailable, "rate_limited");
  assert.equal(report.receivables.pagesFetched, 0);
});

test("lista parcial de contas correntes fica marcada como incompleta", async () => {
  let accountCalls = 0;
  const view = await fetchOmieConnection(CREDENTIALS, [], {
    pauseMs: 0,
    sleep: async () => {},
    maxRateLimitDelayMs: 4_000,
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { call: string; param: { pagina?: number }[] };
      if (body.call === "ListarEmpresas") {
        return jsonResponse({
          pagina: 1,
          total_de_paginas: 1,
          total_de_registros: 1,
          empresas_cadastro: [{ codigo_empresa: 1, razao_social: "Empresa Ficticia", cnpj: "11222333000181", inativa: "N" }],
        });
      }
      accountCalls += 1;
      if (body.param[0]?.pagina === 1) {
        return jsonResponse({
          pagina: 1,
          total_de_paginas: 2,
          total_de_registros: 2,
          ListarContasCorrentes: [{
            nCodCC: 7,
            descricao: "Conta lida",
            codigo_banco: "341",
            numero_conta_corrente: "12345-6",
            inativo: "N",
            tipo_conta_corrente: "CC",
          }],
        });
      }
      return jsonResponse({
        faultstring: "Aguarde 30 segundos para tentar novamente.",
        faultcode: "SOAP-ENV:Client-6",
      }, 429);
    },
  });
  assert.equal(accountCalls, 2);
  assert.equal(view.accounts.length, 1);
  assert.equal(view.accountsStop, "rate_limited");
  assert.equal(view.companiesStop, null);
  assert.equal(view.crosswalk.onlyOmie.length, 1);
});

test("cruzamento casa banco e conta, e separa o que existe só de um lado", () => {
  const omie = [
    account({ code: 1, description: "Itaú fictício", bankCode: "341", branch: "0001", accountNumber: "99991-0" }),
    account({ code: 2, description: "Safra fictício", bankCode: "422", branch: "0099", accountNumber: "88882-1" }),
    account({ code: 3, description: "Inativa casável", bankCode: "341", branch: "0001", accountNumber: "77773-2", inactive: true }),
    account({
      code: 4,
      description: "Caixinha",
      bankCode: "999",
      bankName: "Não se aplica",
      institutionLabel: "Não se aplica",
      accountNumber: "",
      typeCode: "CX",
      typeLabel: "Caixinha",
      nature: "cashbox",
      natureLabel: "Caixinhas",
      natureOrder: 2,
      bankDetailsApplicable: false,
      statementReconciliable: false,
      crosswalkEligible: false,
    }),
  ];
  const local = [
    rsbuild({ id: "a", name: "Itaú operacional", institution: "Itaú", bankCode: "0341", branchId: "1234", accountNumber: "0999910", isActive: true }),
    rsbuild({ id: "b", name: "Conta sem par", institution: "Inter", bankCode: "077", branchId: "0001", accountNumber: "55555-5", isActive: false }),
    rsbuild({ id: "c", name: "Mesmo número, outro banco", bankCode: "033", accountNumber: "99991-0" }),
  ];
  const result = crosswalkBankAccounts(omie, local);
  assert.equal(result.matched.length, 1);
  assert.equal(result.matched[0]?.rsbuild.id, "a");
  assert.equal(result.matched[0]?.branchMismatch, true);
  assert.deepEqual(result.onlyOmie.map((item) => item.code), [2]);
  assert.deepEqual(result.outsideCrosswalk.map((item) => item.code), [4]);
  assert.deepEqual(result.onlyRsbuild.map((item) => item.id), ["b", "c"]);
  assert.equal(JSON.stringify(result).includes(SECRET), false);
});

test("cruzamento casa agência+conta concatenados no cadastro RSBUILD", () => {
  const omie = [
    account({ code: 1, description: "Itaú", bankCode: "341", branch: "7421", accountNumber: "99656-7" }),
    account({ code: 2, description: "Safra", bankCode: "422", branch: "00800", accountNumber: "588764-1" }),
    account({ code: 3, description: "Omie.CASH", bankCode: "450", branch: "0001", accountNumber: "1695783509-8" }),
  ];
  const local = [
    rsbuild({ id: "a", name: "Itaú 7421996567", bankCode: "0341", accountNumber: "7421996567" }),
    rsbuild({ id: "b", name: "Safra 00085887641", bankCode: "422", accountNumber: "00085887641" }),
    rsbuild({ id: "c", name: "Itaú outra conta", bankCode: "0341", accountNumber: "7421992053" }),
  ];
  const result = crosswalkBankAccounts(omie, local);
  assert.equal(result.matched.length, 2);
  assert.deepEqual(result.onlyOmie.map((item) => item.code), [3]);
  assert.deepEqual(result.onlyRsbuild.map((item) => item.id), ["c"]);
});

test("classifica contas Omie por natureza e não trata placeholder como banco", () => {
  const accounts = mapCheckingAccounts({
    ListarContasCorrentes: [
      { nCodCC: 1, descricao: "Caixinha Ana", codigo_banco: "999", tipo_conta_corrente: "CX", inativo: "N" },
      { nCodCC: 2, descricao: "Adiantamento ao Fornecedor", codigo_banco: "ADF", tipo_conta_corrente: "AD", inativo: "N" },
      { nCodCC: 3, descricao: "SafraPay Crédito", codigo_banco: "886", tipo_conta_corrente: "AC", inativo: "N" },
      { nCodCC: 4, descricao: "Itaú", codigo_banco: "341", codigo_agencia: "7421", numero_conta_corrente: "99656-7", tipo_conta_corrente: "CC", inativo: "N" },
      { nCodCC: 5, descricao: "Omie.CASH", codigo_banco: "450", codigo_agencia: "0001", numero_conta_corrente: "1695783509-8", tipo_conta_corrente: "PG", inativo: "N" },
      { nCodCC: 6, descricao: "Crediário", codigo_banco: "999", tipo_conta_corrente: "CN", inativo: "N" },
    ],
  });
  const byCode = new Map(accounts.map((item) => [item.code, item]));
  assert.equal(byCode.get(1)?.nature, "cashbox");
  assert.equal(byCode.get(1)?.institutionLabel, "Não se aplica");
  assert.equal(byCode.get(1)?.bankDetailsApplicable, false);
  assert.equal(byCode.get(2)?.nature, "advance");
  assert.equal(byCode.get(2)?.institutionLabel, "Não se aplica");
  assert.equal(byCode.get(3)?.nature, "card_admin");
  assert.equal(byCode.get(3)?.institutionLabel, "SafraPay (886)");
  assert.equal(byCode.get(3)?.crosswalkEligible, false);
  assert.equal(byCode.get(4)?.nature, "bank");
  assert.equal(byCode.get(4)?.institutionLabel, "Itaú Unibanco (341)");
  assert.equal(byCode.get(4)?.statementReconciliable, true);
  assert.equal(byCode.get(5)?.nature, "bank");
  assert.equal(byCode.get(6)?.nature, "credit_book");

  const view = connectionView({
    checkedAt: "2026-12-20T10:00:00.000Z",
    latencyMs: 10,
    companies: [],
    accounts,
    rsbuildAccounts: [],
  });
  assert.deepEqual(view.accounts.map((item) => item.code), [4, 5, 3, 1, 2, 6]);
  assert.deepEqual(view.crosswalk.onlyOmie.map((item) => item.code), [4, 5]);
  assert.deepEqual(view.crosswalk.outsideCrosswalk.map((item) => item.code), [3, 1, 2, 6]);
});

test("resumo agrupa quantidade e total por status", () => {
  const summary = summarizeTitles([
    { status: "A VENCER", amount: 10.1 },
    { status: "A VENCER", amount: 0.2 },
    { status: "PAGO", amount: 5 },
  ]);
  assert.equal(summary.count, 3);
  assert.equal(summary.total, 15.3);
  assert.equal(summary.byStatus.find((item) => item.status === "A VENCER")?.count, 2);
  assert.equal(summary.byStatus.find((item) => item.status === "PAGO")?.total, 5);
});

test("credenciais saem só de OMIE_APP_KEY e OMIE_APP_SECRET e o smoke imprime agregados", async () => {
  assert.equal(readOmieEnvCredentials({}), null);
  assert.equal(readOmieEnvCredentials({ OMIE_APP_KEY: "curta", OMIE_APP_SECRET: SECRET }), null);
  assert.equal(readOmieEnvCredentials({ OMIE_APP_KEY_MUNDO: KEY, OMIE_APP_SECRET_MUNDO: SECRET }), null);
  assert.deepEqual(readOmieEnvCredentials({ OMIE_APP_KEY: ` ${KEY} `, OMIE_APP_SECRET: SECRET }), CREDENTIALS);

  const requests: number[] = [];
  const report = await runOmieSmoke(CREDENTIALS, 2026, 11, {
    pauseMs: 0,
    sleep: async () => {},
    clock: { now: (() => {
      let value = 1_700_000_000_000;
      return () => {
        const current = value;
        value += 40;
        return current;
      };
    })() },
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { call: string; param: { pagina?: number }[] };
      requests.push(Number(body.param[0]?.pagina ?? 0));
      if (body.call === "ListarEmpresas") {
        return jsonResponse({
          empresas_cadastro: [{ codigo_empresa: 1, razao_social: "Empresa Ficticia Ltda", nome_fantasia: "Fantasia", cnpj: "00000000000191", inativa: "N" }],
        });
      }
      if (body.call === "ListarContasCorrentes") {
        return jsonResponse({
          total_de_paginas: 1,
          total_de_registros: 2,
          ListarContasCorrentes: [
            { nCodCC: 1, descricao: "Conta fictícia", codigo_banco: "341", codigo_agencia: "0001", numero_conta_corrente: "99991-0", inativo: "N", tipo_conta_corrente: "CC" },
            { nCodCC: 2, descricao: "Conta inativa", codigo_banco: "422", numero_conta_corrente: "88882-1", inativo: "S", tipo_conta_corrente: "CC" },
          ],
        });
      }
      if (body.call === "ListarContasPagar") {
        assert.equal(body.param[0]?.pagina, 1);
        return jsonResponse({
          total_de_paginas: 4,
          total_de_registros: 320,
          conta_pagar_cadastro: [
            { valor_documento: 80, status_titulo: "ATRASADO" },
            { valor_documento: 20, status_titulo: "PAGO" },
          ],
        });
      }
      return jsonResponse({
        total_de_paginas: 3,
        total_de_registros: 210,
        conta_receber_cadastro: [{ valor_documento: 15.5, status_titulo: "EM ABERTO" }],
      });
    },
  });

  assert.equal(report.companies, 1);
  assert.deepEqual(report.checkingAccounts, { total: 2, active: 1, inactive: 1 });
  assert.equal(report.payables.reportedTotal, 320);
  assert.equal(report.payables.pageRecords, 2);
  assert.equal(report.payables.pageAmount, 100);
  assert.equal(report.receivables.pageAmount, 15.5);
  assert.equal(report.latencyMs, 40);
  const serialized = JSON.stringify(report);
  assert.equal(containsSecret(serialized, CREDENTIALS), false);
  assert.equal(serialized.includes("Empresa Ficticia"), false);
  assert.equal(serialized.includes("99991"), false);
  assert.equal(serialized.includes("00000000000191"), false);
  assert.deepEqual(requests.filter((page) => page > 1), []);
});

test("status da conexão cruza contas sem devolver credencial", async () => {
  const view = await fetchOmieConnection(CREDENTIALS, [
    rsbuild({ id: "local-1", name: "Itaú fictício", bankCode: "0341", branchId: "0001", accountNumber: "99991-0" }),
  ], {
    pauseMs: 0,
    sleep: async () => {},
    clock: { now: () => 1_700_000_000_000 },
    fetchImpl: async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as { call: string };
      if (body.call === "ListarEmpresas") {
        return jsonResponse({
          total_de_paginas: 1,
          empresas_cadastro: [{ codigo_empresa: 9, razao_social: "Mundo Fictício Ltda", nome_fantasia: "Sabor Fictício", cnpj: "11222333000181", inativa: "N" }],
        });
      }
      return jsonResponse({
        total_de_paginas: 1,
        total_de_registros: 1,
        ListarContasCorrentes: [{
          nCodCC: 15,
          descricao: "Conta demonstração",
          codigo_banco: "341",
          codigo_agencia: "0001",
          numero_conta_corrente: "99991-0",
          inativo: "N",
          tipo_conta_corrente: "CC",
        }],
      });
    },
  });
  assert.equal(view.status, "connected");
  assert.equal(view.company?.cnpjFormatted, "11.222.333/0001-81");
  assert.equal(view.accounts[0]?.bankName, "Itaú Unibanco");
  assert.equal(view.crosswalk.matched.length, 1);
  assert.equal(view.activeCount, 1);
  assert.equal(JSON.stringify(view).includes(SECRET), false);
});

test("leitura de produção e sincronização promovida só no Mundo do Sabor operacional", () => {
  assert.equal(isOmieProductionReadOnlySlug("mundo_sabor"), true);
  assert.equal(isOmieProductionReadOnlySlug("mundo-do-sabor"), true);
  assert.equal(isOmieProductionReadOnlySlug("mundo_sabor_qa"), false);
  assert.equal(isOmieProductionReadOnlySlug("hub_acai"), false);
  assert.equal(isOmieProductionReadOnlySlug("mundo-sabor-sandbox"), false);
  assert.equal(isOmieApiSyncEnabledForSlug("mundo_sabor"), true, "promovido após homologação QA 2026-12-19");
  assert.equal(isOmieApiSyncEnabledForSlug("mundo_sabor_qa"), true);
});

test("a rota exige conciliação e gate de homologação, não grava e o cliente não loga credencial", () => {
  const route = fs.readFileSync(path.join(ROOT, "app/api/omie/read-only/route.ts"), "utf8");
  const client = fs.readFileSync(path.join(ROOT, "lib/omie/read-only-client.ts"), "utf8");
  assert.match(route, /requireOrgContext\(/);
  assert.match(route, /"reconciliation"/);
  assert.match(route, /requireOmieGate/);
  // Abertura de tela lê o registro local: sem credencial descriptografada,
  // sem chamada à Omie para mostrar estado.
  assert.doesNotMatch(route, /resolveStoredOrgOmieCredentials|fetchOmieConnection|executeOmieCall/);
  assert.doesNotMatch(route, /readOmieEnvCredentials|OMIE_APP_KEY|OMIE_APP_SECRET/);
  assert.match(route, /buildLocalRegistryStatus/);
  assert.match(route, /hasActiveStoredOmieCredentials/);
  const store = fs.readFileSync(path.join(ROOT, "lib/erp-credentials-store.ts"), "utf8");
  assert.match(store, /resolveStoredOrgOmieCredentials/);
  assert.match(store, /hasActiveStoredOmieCredentials/);
  assert.doesNotMatch(store, /legacyGlobalOmieCredentials/);
  assert.doesNotMatch(store, /process\.env\["OMIE_APP_KEY"\]|process\.env\["OMIE_APP_SECRET"\]/);
  const view = fs.readFileSync(path.join(ROOT, "app/components/finance/omie-read-only-view.tsx"), "utf8");
  assert.match(view, /legacyMundo/);
  assert.match(view, /Primeiro os dois lados: títulos do Omie e extrato bancário/);
  assert.match(view, /Fluxo da conciliação/);
  assert.match(view, /Registro local/);
  assert.match(view, /Abrir esta tela não chama a Omie/);
  assert.match(view, /setTitles\(null\)/);
  assert.match(view, /titles && !titlesLoading/);
  assert.ok(view.indexOf("Registro local") < view.indexOf("Títulos do mês"));
  assert.doesNotMatch(route, /\.(insert|update|delete|upsert)\(/);
  assert.doesNotMatch(client, /console\.(log|info|debug|error|warn)/);
  assert.match(client, /assertOmieReadOnlyCall/);
});

test("validação de credencial usa ListarContasReceber, não o ListarResumo inexistente", () => {
  const client = fs.readFileSync(path.join(ROOT, "lib/omie-client.ts"), "utf8");
  assert.match(client, /"ListarContasReceber"/);
  assert.doesNotMatch(client, /"ListarResumo"/);
  assert.deepEqual(buildListReceivableTitlesParam({ nPagina: 1, nRegPorPagina: 1 }), {
    pagina: 1,
    registros_por_pagina: 1,
    apenas_importado_api: "N",
    filtrar_apenas_titulos_em_aberto: "S",
  });
  assert.equal(buildListReceivableTitlesParam({ nRegPorPagina: 500 }).registros_por_pagina, 100);
});
