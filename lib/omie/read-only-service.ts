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
  OMIE_ROUTE_BUDGET_MS,
  OMIE_ROUTE_MAX_RATE_LIMIT_DELAY_MS,
  OMIE_ROUTE_PAGE_RESERVE_MS,
  OmieClientError,
  buildOmieMonthPeriod,
  buildTitleListParam,
  type OmieEnvCredentials,
  type OmieMonthPeriod,
} from "./read-only-policy";
import {
  buildTitleReport,
  connectionView,
  type OmieReadStop,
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
  deadlineAt?: number;
  maxRateLimitDelayMs?: number;
};

export function omieRouteBudget(now = Date.now()): Pick<OmieCallDeps, "deadlineAt" | "maxRateLimitDelayMs"> {
  return {
    deadlineAt: now + OMIE_ROUTE_BUDGET_MS,
    maxRateLimitDelayMs: OMIE_ROUTE_MAX_RATE_LIMIT_DELAY_MS,
  };
}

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
  const now = () => options.deps.clock?.now() ?? Date.now();
  const records: T[] = [];
  let reportedTotal = 0;
  let reportedPages = 0;
  let pagesFetched = 0;
  let stoppedEarly = false;
  let stop: OmieReadStop | null = null;

  const pageFitsBudget = () => {
    if (options.deps.deadlineAt === undefined) return true;
    return options.deps.deadlineAt - now() >= OMIE_ROUTE_PAGE_RESERVE_MS;
  };

  for (let page = 1; page <= options.maxPages; page += 1) {
    if (!pageFitsBudget()) {
      if (pagesFetched === 0) {
        throw new OmieClientError("A consulta não coube no tempo da rota.", "TIMEOUT");
      }
      stoppedEarly = true;
      stop = "timeout";
      break;
    }
    if (page > 1 && pauseMs > 0) await sleep(pauseMs);
    let payload: unknown;
    try {
      payload = await executeOmieCall<unknown>({
        credentials: options.credentials,
        path: options.path,
        call: options.call,
        param: [options.paramForPage(page)],
        fetchImpl: options.deps.fetchImpl,
        sleep,
        deadlineAt: options.deps.deadlineAt,
        maxRateLimitDelayMs: options.deps.maxRateLimitDelayMs,
        now,
      });
    } catch (error) {
      if (pagesFetched > 0 && error instanceof OmieClientError && (error.code === "TIMEOUT" || error.code === "omie_rate_limited")) {
        stoppedEarly = true;
        stop = error.code === "omie_rate_limited" ? "rate_limited" : "timeout";
        break;
      }
      throw error;
    }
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
    truncated: reportedPages > pagesFetched || stoppedEarly,
    stop: stop ?? (reportedPages > pagesFetched ? "page_cap" : null),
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
    companiesStop: collected.stop,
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
  return { records: collected.records, stop: collected.stop };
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
    companiesStop: companies.companiesStop,
    accounts: accounts.records,
    accountsStop: accounts.stop,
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

function unavailableReport(direction: "pagar" | "receber", unavailable: "timeout" | "rate_limited"): TitleReport {
  return {
    direction,
    count: 0,
    total: 0,
    byStatus: [],
    reportedTotal: 0,
    pagesFetched: 0,
    pagesReported: 0,
    truncated: true,
    titles: [],
    listLimited: false,
    unavailable,
  };
}

function sideFitsBudget(deps: OmieCallDeps): boolean {
  if (deps.deadlineAt === undefined) return true;
  const now = deps.clock?.now() ?? Date.now();
  return deps.deadlineAt - now >= OMIE_ROUTE_PAGE_RESERVE_MS;
}

export async function fetchOmieMonthTitles(
  credentials: OmieEnvCredentials,
  year: number,
  month: number,
  deps: OmieCallDeps = {}
): Promise<TitlesView> {
  const period = buildOmieMonthPeriod(year, month);
  const payables = await fetchTitleSide(credentials, "pagar", period, deps);
  if (!sideFitsBudget(deps)) {
    return titlesView(period, payables, unavailableReport("receber", "timeout"));
  }
  await pause(deps);
  try {
    const receivables = await fetchTitleSide(credentials, "receber", period, deps);
    return titlesView(period, payables, receivables);
  } catch (error) {
    if (error instanceof OmieClientError && error.code === "omie_rate_limited") {
      return titlesView(period, payables, unavailableReport("receber", "rate_limited"));
    }
    if (error instanceof OmieClientError && error.code === "TIMEOUT") {
      return titlesView(period, payables, unavailableReport("receber", "timeout"));
    }
    throw error;
  }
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
      total: accounts.records.length,
      active: accounts.records.filter((account) => !account.inactive).length,
      inactive: accounts.records.filter((account) => account.inactive).length,
    },
    payables,
    receivables,
  };
}
