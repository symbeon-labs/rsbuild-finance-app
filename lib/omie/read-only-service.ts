/**
 * Consultas de leitura usadas pela tela e pelo smoke test.
 * Paginação sequencial, com pausa, e teto de páginas para não percorrer o cadastro inteiro.
 */

import { executeOmieCall, type OmieFetch } from "./read-only-client";
import {
  OMIE_ACCOUNT_PAGE_SIZE,
  OMIE_COMPANY_PAGE_SIZE,
  OMIE_MAX_ACCOUNT_PAGES,
  OMIE_MAX_COMPANY_PAGES,
  OMIE_MAX_TITLE_PAGES,
  OMIE_PAGE_PAUSE_MS,
  OMIE_READ_ENDPOINTS,
  buildOmieMonthPeriod,
  buildTitleListParam,
  type OmieEnvCredentials,
  type OmieMonthPeriod,
} from "./read-only-policy";
import {
  buildTitleReport,
  connectionView,
  mapCheckingAccounts,
  mapCompanies,
  pageAggregate,
  pagingOf,
  titlesOf,
  titlesView,
  type CollectedPages,
  type ConnectionView,
  type PageAggregate,
  type RsbuildBankAccountView,
  type TitleReport,
  type TitleView,
  type TitlesView,
} from "./read-only-report";

export type OmieCallDeps = {
  fetchImpl?: OmieFetch;
  sleep?: (ms: number) => Promise<void>;
  clock?: { now(): number };
  pauseMs?: number;
  maxTitlePages?: number;
};

const realSleep = (ms: number) => new Promise<void>((resolve) => {
  setTimeout(resolve, ms);
});

function sleepOf(deps: OmieCallDeps): (ms: number) => Promise<void> {
  return deps.sleep ?? realSleep;
}

async function pause(deps: OmieCallDeps): Promise<void> {
  const pauseMs = deps.pauseMs ?? OMIE_PAGE_PAUSE_MS;
  if (pauseMs > 0) await sleepOf(deps)(pauseMs);
}

async function collect<T>(options: {
  credentials: OmieEnvCredentials;
  path: string;
  call: string;
  paramForPage: (page: number) => Record<string, unknown>;
  readPage: (payload: unknown) => T[];
  maxPages: number;
  deps: OmieCallDeps;
}): Promise<CollectedPages<T>> {
  const pauseMs = options.deps.pauseMs ?? OMIE_PAGE_PAUSE_MS;
  const sleep = sleepOf(options.deps);
  const records: T[] = [];
  let reportedTotal = 0;
  let reportedPages = 0;
  let pagesFetched = 0;

  for (let page = 1; page <= options.maxPages; page += 1) {
    if (page > 1 && pauseMs > 0) await sleep(pauseMs);
    const payload = await executeOmieCall<unknown>({
      credentials: options.credentials,
      path: options.path,
      call: options.call,
      param: [options.paramForPage(page)],
      fetchImpl: options.deps.fetchImpl,
      sleep: sleepOf(options.deps),
    });
    const pageRecords = options.readPage(payload);
    const paging = pagingOf(payload, pageRecords.length);
    if (page === 1) {
      reportedTotal = paging.totalRecords;
      reportedPages = paging.totalPages;
    }
    pagesFetched += 1;
    records.push(...pageRecords);
    const target = reportedPages > 0 ? Math.min(reportedPages, options.maxPages) : page;
    if (page >= target || pageRecords.length === 0) break;
  }

  return {
    records,
    reportedTotal,
    reportedPages,
    pagesFetched,
    truncated: reportedPages > pagesFetched,
  };
}

export async function fetchOmieCompanies(credentials: OmieEnvCredentials, deps: OmieCallDeps = {}) {
  const clock = deps.clock ?? { now: () => Date.now() };
  const started = clock.now();
  const collected = await collect({
    credentials,
    path: OMIE_READ_ENDPOINTS.companies.path,
    call: OMIE_READ_ENDPOINTS.companies.call,
    paramForPage: (page) => ({
      pagina: page,
      registros_por_pagina: OMIE_COMPANY_PAGE_SIZE,
      apenas_importado_api: "N",
    }),
    readPage: (payload) => mapCompanies(payload),
    maxPages: OMIE_MAX_COMPANY_PAGES,
    deps,
  });
  return {
    companies: collected.records,
    latencyMs: clock.now() - started,
    checkedAt: new Date(started).toISOString(),
  };
}

export async function fetchOmieCheckingAccounts(credentials: OmieEnvCredentials, deps: OmieCallDeps = {}) {
  const collected = await collect({
    credentials,
    path: OMIE_READ_ENDPOINTS.accounts.path,
    call: OMIE_READ_ENDPOINTS.accounts.call,
    paramForPage: (page) => ({
      pagina: page,
      registros_por_pagina: OMIE_ACCOUNT_PAGE_SIZE,
      apenas_importado_api: "N",
    }),
    readPage: (payload) => mapCheckingAccounts(payload),
    maxPages: OMIE_MAX_ACCOUNT_PAGES,
    deps,
  });
  return collected.records;
}

export async function fetchOmieConnection(
  credentials: OmieEnvCredentials,
  rsbuildAccounts: RsbuildBankAccountView[],
  deps: OmieCallDeps = {}
): Promise<ConnectionView> {
  const companies = await fetchOmieCompanies(credentials, deps);
  await pause(deps);
  const accounts = await fetchOmieCheckingAccounts(credentials, deps);
  return connectionView({
    checkedAt: companies.checkedAt,
    latencyMs: companies.latencyMs,
    companies: companies.companies,
    accounts,
    rsbuildAccounts,
  });
}

async function fetchTitleSide(
  credentials: OmieEnvCredentials,
  direction: "pagar" | "receber",
  period: OmieMonthPeriod,
  deps: OmieCallDeps
): Promise<TitleReport> {
  const endpoint = direction === "pagar" ? OMIE_READ_ENDPOINTS.payables : OMIE_READ_ENDPOINTS.receivables;
  const collected = await collect<TitleView>({
    credentials,
    path: endpoint.path,
    call: endpoint.call,
    paramForPage: (page) => buildTitleListParam(period, page),
    readPage: (payload) => titlesOf(payload, direction),
    maxPages: deps.maxTitlePages ?? OMIE_MAX_TITLE_PAGES,
    deps,
  });
  return buildTitleReport(direction, collected);
}

export async function fetchOmieMonthTitles(
  credentials: OmieEnvCredentials,
  year: number,
  month: number,
  deps: OmieCallDeps = {}
): Promise<TitlesView> {
  const period = buildOmieMonthPeriod(year, month);
  const payables = await fetchTitleSide(credentials, "pagar", period, deps);
  await pause(deps);
  const receivables = await fetchTitleSide(credentials, "receber", period, deps);
  return titlesView(period, payables, receivables);
}

export type OmieSmokeReport = {
  mode: "read-only";
  period: { de: string; ate: string };
  latencyMs: number;
  companies: number;
  checkingAccounts: { total: number; active: number; inactive: number };
  payables: PageAggregate;
  receivables: PageAggregate;
};

async function fetchOneTitlePage(
  credentials: OmieEnvCredentials,
  direction: "pagar" | "receber",
  period: OmieMonthPeriod,
  deps: OmieCallDeps
): Promise<PageAggregate> {
  const endpoint = direction === "pagar" ? OMIE_READ_ENDPOINTS.payables : OMIE_READ_ENDPOINTS.receivables;
  const payload = await executeOmieCall<unknown>({
    credentials,
    path: endpoint.path,
    call: endpoint.call,
    param: [buildTitleListParam(period, 1)],
    fetchImpl: deps.fetchImpl,
    sleep: sleepOf(deps),
  });
  const titles = titlesOf(payload, direction);
  const paging = pagingOf(payload, titles.length);
  return pageAggregate(titles, paging.totalRecords, paging.totalPages);
}

/** Uma página de cada lista. O retorno só tem contagens e somas. */
export async function runOmieSmoke(
  credentials: OmieEnvCredentials,
  year: number,
  month: number,
  deps: OmieCallDeps = {}
): Promise<OmieSmokeReport> {
  const period = buildOmieMonthPeriod(year, month);
  const companies = await fetchOmieCompanies(credentials, deps);
  await pause(deps);
  const accounts = await fetchOmieCheckingAccounts(credentials, deps);
  await pause(deps);
  const payables = await fetchOneTitlePage(credentials, "pagar", period, deps);
  await pause(deps);
  const receivables = await fetchOneTitlePage(credentials, "receber", period, deps);
  return {
    mode: "read-only",
    period: { de: period.de, ate: period.ate },
    latencyMs: Math.max(0, Math.round(companies.latencyMs)),
    companies: companies.companies.length,
    checkingAccounts: {
      total: accounts.length,
      active: accounts.filter((account) => !account.inactive).length,
      inactive: accounts.filter((account) => account.inactive).length,
    },
    payables,
    receivables,
  };
}
