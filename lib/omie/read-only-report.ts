/**
 * Mapeamento, resumo e cruzamento das respostas de leitura do Omie.
 * Não chama a rede e não recebe credenciais.
 */

import { BANK_REGISTRY } from "../bank-identification";
import {
  accountNatureBinding,
  cardAdministratorFromAccount,
  type AccountNatureBinding,
  type CardAdministrator
} from "../card-administrator";
import { OMIE_PERIOD_FILTER_NOTE, OMIE_TITLE_LIST_LIMIT, type OmieMonthPeriod } from "./read-only-policy";

export type OmieCompanyView = {
  code: number;
  legalName: string;
  tradeName: string;
  cnpj: string;
  cnpjFormatted: string;
  inactive: boolean;
};

export type OmieAccountNature =
  | "bank"
  | "card_admin"
  | "cashbox"
  | "advance"
  | "credit_book"
  | "other_financial";

export type OmieAccountView = {
  code: number;
  description: string;
  bankCode: string;
  bankName: string;
  institutionLabel: string;
  branch: string;
  accountNumber: string;
  inactive: boolean;
  typeCode: string;
  typeLabel: string;
  nature: OmieAccountNature;
  natureLabel: string;
  natureOrder: number;
  bankDetailsApplicable: boolean;
  statementReconciliable: boolean;
  crosswalkEligible: boolean;
  /** Como a conta se amarra: extrato, resumo da administradora ou sem par bancário. */
  binding: AccountNatureBinding;
  /** Administradora identificada (só natureza AC); nunca conta corrente fictícia. */
  administrator: Omit<CardAdministrator, "via"> | null;
};

export type RsbuildBankAccountView = {
  id: string;
  name: string;
  institution: string | null;
  bankCode: string | null;
  branchId: string | null;
  accountNumber: string | null;
  isActive: boolean;
};

export type AccountMatch = {
  omie: OmieAccountView;
  rsbuild: RsbuildBankAccountView;
  branchMismatch: boolean;
};

export type AccountCrosswalk = {
  matched: AccountMatch[];
  onlyOmie: OmieAccountView[];
  onlyRsbuild: RsbuildBankAccountView[];
  outsideCrosswalk: OmieAccountView[];
};

export type TitleView = {
  id: number;
  documentNumber: string;
  counterpartyName?: string;
  dueDate: string;
  amount: number;
  status: string;
  accountId: number | null;
  categoryCode: string;
};

export type StatusTotal = {
  status: string;
  count: number;
  total: number;
};

export type TitleSummary = {
  count: number;
  total: number;
  byStatus: StatusTotal[];
};

export type OmieReadStop = "timeout" | "rate_limited" | "page_cap";

export type TitleReport = TitleSummary & {
  direction: "pagar" | "receber";
  reportedTotal: number;
  pagesFetched: number;
  pagesReported: number;
  truncated: boolean;
  titles: TitleView[];
  listLimited: boolean;
  /** Preenchido quando nenhuma página deste lado voltou. O total 0 não é um número do Omie. */
  unavailable: "timeout" | "rate_limited" | null;
};

export type PageAggregate = {
  pageRecords: number;
  reportedTotal: number;
  reportedPages: number;
  pageAmount: number;
  byStatus: StatusTotal[];
};

const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  AC: "Administradora de cartões",
  AD: "Adiantamento",
  CA: "Conta aplicação",
  CC: "Conta corrente",
  CE: "Conta empréstimo",
  CG: "Conta garantida",
  CN: "Crediário",
  CP: "Poupança",
  CR: "Cartão de crédito",
  CV: "Carteira virtual",
  CX: "Caixinha",
  MT: "Mútuo",
  PG: "Conta de pagamento",
};

export const OMIE_ACCOUNT_NATURE_LABELS: Record<OmieAccountNature, string> = {
  bank: "Contas bancárias e de pagamento",
  card_admin: "Administradoras de cartão",
  cashbox: "Caixinhas",
  advance: "Adiantamentos",
  credit_book: "Crediário",
  other_financial: "Outras contas financeiras",
};

export const OMIE_ACCOUNT_NATURE_ORDER: Record<OmieAccountNature, number> = {
  bank: 0,
  card_admin: 1,
  cashbox: 2,
  advance: 3,
  credit_book: 4,
  other_financial: 5,
};

const STATEMENT_RECONCILIABLE_TYPES = new Set(["CC", "PG", "CA", "CP", "CV"]);

export function classifyOmieAccountNature(typeCode: string): OmieAccountNature {
  const type = typeCode.trim().toUpperCase();
  if (STATEMENT_RECONCILIABLE_TYPES.has(type)) return "bank";
  if (type === "AC") return "card_admin";
  if (type === "CX") return "cashbox";
  if (type === "AD") return "advance";
  if (type === "CN") return "credit_book";
  return "other_financial";
}

function hasBankDetailsByNature(nature: OmieAccountNature): boolean {
  return nature === "bank" || nature === "other_financial";
}

export function canonicalBankCode(value: string | null | undefined): string {
  return (value ?? "").replace(/\D/g, "").replace(/^0+/, "");
}

export function canonicalAccountNumber(value: string | null | undefined): string {
  return (value ?? "").replace(/\D/g, "").replace(/^0+/, "");
}

export function isOmieInactive(flag: unknown): boolean {
  return typeof flag === "string" && flag.trim().toUpperCase() === "S";
}

export function formatCnpj(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (digits.length !== 14) return value.trim();
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}

export function omieBankName(code: string): string {
  const canonical = canonicalBankCode(code);
  if (!canonical || canonical === "999") return "Instituição não informada";
  return BANK_REGISTRY[canonical] ?? `Instituição ${code.trim()}`;
}

function omieInstitutionLabel(input: {
  nature: OmieAccountNature;
  bankCode: string;
  bankName: string;
}): string {
  if (!hasBankDetailsByNature(input.nature) && input.nature !== "card_admin") {
    return "Não se aplica";
  }
  const code = input.bankCode.trim();
  const canonical = canonicalBankCode(code);
  if (input.nature === "card_admin") {
    // Código de administradora (ex.: SafraPay 886) não é código COMPE de
    // banco: o nome vem do cadastro de administradoras, não do BANK_REGISTRY.
    const administrator = cardAdministratorFromAccount({ description: "", bankCode: code });
    if (administrator) return `${administrator.name} (${code})`;
    if (canonical && BANK_REGISTRY[canonical]) return `${input.bankName} (${code})`;
    return code ? `Código Omie ${code}` : "Não informado";
  }
  if (!code || !canonical || canonical === "999") return "Não informado";
  return `${input.bankName} (${code})`;
}

function text(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function integer(value: unknown): number | null {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  if (!Number.isFinite(parsed)) return null;
  return Math.trunc(parsed);
}

function money(value: unknown): number {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value.replace(",", ".")) : NaN;
  if (!Number.isFinite(parsed)) return 0;
  return parsed;
}

function record(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function asObject(value: unknown): Record<string, unknown> | null {
  return record(value);
}

export function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function pagingOf(payload: unknown, recordCount: number): { totalPages: number; totalRecords: number } {
  const body = record(payload);
  const totalPages = integer(body?.total_de_paginas);
  const totalRecords = integer(body?.total_de_registros);
  return {
    totalPages: totalPages && totalPages > 0 ? totalPages : recordCount > 0 ? 1 : 0,
    totalRecords: totalRecords ?? recordCount,
  };
}

export function mapCompanies(payload: unknown): OmieCompanyView[] {
  const body = record(payload);
  return asList(body?.empresas_cadastro).map((item) => {
    const row = record(item);
    const cnpj = text(row?.cnpj);
    return {
      code: integer(row?.codigo_empresa) ?? 0,
      legalName: text(row?.razao_social) || "Empresa sem razão social",
      tradeName: text(row?.nome_fantasia),
      cnpj,
      cnpjFormatted: formatCnpj(cnpj),
      inactive: isOmieInactive(row?.inativa),
    };
  });
}

export function pickPrimaryCompany(companies: OmieCompanyView[]): OmieCompanyView | null {
  return companies.find((company) => !company.inactive) ?? companies[0] ?? null;
}

export function mapCheckingAccounts(payload: unknown): OmieAccountView[] {
  const body = record(payload);
  return asList(body?.ListarContasCorrentes).map((item) => {
    const row = record(item);
    const bankCode = text(row?.codigo_banco);
    const typeCode = text(row?.tipo_conta_corrente).toUpperCase();
    const nature = classifyOmieAccountNature(typeCode);
    const bankDetailsApplicable = hasBankDetailsByNature(nature);
    const bankName = bankDetailsApplicable || nature === "card_admin"
      ? omieBankName(bankCode)
      : "Não se aplica";
    const branch = text(row?.codigo_agencia) || text(row?.nome_agencia) || text(row?.nCodAgencia);
    const accountNumber = text(row?.numero_conta_corrente) || text(row?.nNumConta);
    const statementReconciliable = nature === "bank";
    return {
      code: integer(row?.nCodCC) ?? 0,
      description: text(row?.descricao) || "Conta sem descrição",
      bankCode,
      bankName,
      institutionLabel: omieInstitutionLabel({ nature, bankCode, bankName }),
      branch,
      accountNumber,
      inactive: isOmieInactive(row?.inativo),
      typeCode,
      typeLabel: ACCOUNT_TYPE_LABELS[typeCode] ?? (typeCode || "Tipo não informado"),
      nature,
      natureLabel: OMIE_ACCOUNT_NATURE_LABELS[nature],
      natureOrder: OMIE_ACCOUNT_NATURE_ORDER[nature],
      bankDetailsApplicable,
      statementReconciliable,
      crosswalkEligible: statementReconciliable || (nature === "other_financial" && Boolean(accountNumber)),
      binding: accountNatureBinding(nature),
      administrator:
        nature === "card_admin"
          ? cardAdministratorFromAccount({ description: text(row?.descricao), bankCode })
          : null,
    };
  });
}

export function mapTitle(item: unknown): TitleView {
  const row = record(item);
  return {
    id: integer(row?.codigo_lancamento_omie) ?? 0,
    documentNumber: text(row?.numero_documento) || text(row?.numero_documento_fiscal) || "—",
    dueDate: text(row?.data_vencimento),
    amount: money(row?.valor_documento),
    status: text(row?.status_titulo) || "SEM STATUS",
    accountId: integer(row?.id_conta_corrente),
    categoryCode: text(row?.codigo_categoria),
  };
}

export function titlesOf(payload: unknown, direction: "pagar" | "receber"): TitleView[] {
  const body = record(payload);
  const key = direction === "pagar" ? "conta_pagar_cadastro" : "conta_receber_cadastro";
  return asList(body?.[key]).map(mapTitle);
}

export function summarizeTitles(titles: Pick<TitleView, "status" | "amount">[]): TitleSummary {
  const buckets = new Map<string, { count: number; cents: number }>();
  let cents = 0;
  for (const title of titles) {
    const status = title.status.trim() || "SEM STATUS";
    const value = Number.isFinite(title.amount) ? Math.round(title.amount * 100) : 0;
    cents += value;
    const bucket = buckets.get(status) ?? { count: 0, cents: 0 };
    bucket.count += 1;
    bucket.cents += value;
    buckets.set(status, bucket);
  }
  return {
    count: titles.length,
    total: cents / 100,
    byStatus: [...buckets.entries()]
      .map(([status, bucket]) => ({ status, count: bucket.count, total: bucket.cents / 100 }))
      .sort((left, right) => right.total - left.total || left.status.localeCompare(right.status, "pt-BR")),
  };
}

function matchKey(bankCode: string | null | undefined, accountNumber: string | null | undefined): string | null {
  const bank = canonicalBankCode(bankCode);
  const account = canonicalAccountNumber(accountNumber);
  if (!bank || !account) return null;
  return `${bank}:${account}`;
}

/**
 * O cadastro RSBUILD grava agência+conta concatenados (ex.: 7421996567 =
 * agência 7421 + conta 99656-7) enquanto a Omie separa os campos. Casa quando
 * o banco é o mesmo e um número termina com o outro, com o prefixo conferindo
 * com a agência quando ela é conhecida.
 */
function accountsMatch(omie: OmieAccountView, rsbuild: RsbuildBankAccountView): boolean {
  if (canonicalBankCode(omie.bankCode) !== canonicalBankCode(rsbuild.bankCode)) return false;
  const a = canonicalAccountNumber(omie.accountNumber);
  const b = canonicalAccountNumber(rsbuild.accountNumber);
  if (!a || !b) return false;
  if (a === b) return true;
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  if (shorter.length < 6 || !longer.endsWith(shorter)) return false;
  const prefix = longer.slice(0, longer.length - shorter.length);
  const branch = canonicalBankCode(omie.branch) || canonicalBankCode(rsbuild.branchId);
  return !branch || prefix === branch || prefix.endsWith(branch) || prefix === branch.replace(/0+$/, "");
}

function branchesDiffer(left: string | null | undefined, right: string | null | undefined): boolean {
  const a = canonicalBankCode(left);
  const b = canonicalBankCode(right);
  return Boolean(a && b && a !== b);
}

/**
 * Cruza somente contas ativas que podem corresponder a uma conta bancária no
 * RSBUILD. Caixinhas, adiantamentos, crediário e administradoras ficam fora do
 * cruzamento por natureza; ausência de agência/conta nelas não é divergência.
 * Não grava.
 */
export function crosswalkBankAccounts(omieAccounts: OmieAccountView[], rsbuildAccounts: RsbuildBankAccountView[]): AccountCrosswalk {
  const pool = rsbuildAccounts.map((account) => ({ account, used: false }));
  const matched: AccountMatch[] = [];
  const onlyOmie: OmieAccountView[] = [];
  const outsideCrosswalk: OmieAccountView[] = [];

  for (const omie of omieAccounts.filter((account) => !account.inactive)) {
    if (!omie.crosswalkEligible) {
      outsideCrosswalk.push(omie);
      continue;
    }
    const found = pool.find((item) => !item.used && accountsMatch(omie, item.account));
    if (!found) {
      onlyOmie.push(omie);
      continue;
    }
    found.used = true;
    matched.push({
      omie,
      rsbuild: found.account,
      branchMismatch: branchesDiffer(omie.branch, found.account.branchId),
    });
  }

  return {
    matched,
    onlyOmie,
    onlyRsbuild: pool.filter((item) => !item.used).map((item) => item.account),
    outsideCrosswalk,
  };
}

export function limitTitles(titles: TitleView[]): { titles: TitleView[]; listLimited: boolean } {
  if (titles.length <= OMIE_TITLE_LIST_LIMIT) return { titles, listLimited: false };
  return { titles: titles.slice(0, OMIE_TITLE_LIST_LIMIT), listLimited: true };
}

export type CollectedPages<T> = {
  records: T[];
  reportedTotal: number;
  reportedPages: number;
  pagesFetched: number;
  truncated: boolean;
  stop: OmieReadStop | null;
};

export function buildTitleReport(direction: "pagar" | "receber", collected: CollectedPages<TitleView>): TitleReport {
  const summary = summarizeTitles(collected.records);
  const limited = limitTitles(collected.records);
  return {
    direction,
    ...summary,
    reportedTotal: collected.reportedTotal,
    pagesFetched: collected.pagesFetched,
    pagesReported: collected.reportedPages,
    truncated: collected.truncated,
    titles: limited.titles,
    listLimited: limited.listLimited,
    unavailable: null,
  };
}

export function pageAggregate(titles: TitleView[], reportedTotal: number, reportedPages: number): PageAggregate {
  const summary = summarizeTitles(titles);
  return {
    pageRecords: summary.count,
    reportedTotal,
    reportedPages,
    pageAmount: summary.total,
    byStatus: summary.byStatus,
  };
}

export type ConnectionView = {
  status: "connected";
  checkedAt: string;
  latencyMs: number;
  company: OmieCompanyView | null;
  companyCount: number;
  accounts: OmieAccountView[];
  activeCount: number;
  inactiveCount: number;
  crosswalk: AccountCrosswalk;
  companiesStop: OmieReadStop | null;
  accountsStop: OmieReadStop | null;
  readOnly: true;
};

export type TitlesView = {
  period: OmieMonthPeriod;
  filterNote: string;
  payables: TitleReport;
  receivables: TitleReport;
  readOnly: true;
};

export function connectionView(input: {
  checkedAt: string;
  latencyMs: number;
  companies: OmieCompanyView[];
  accounts: OmieAccountView[];
  rsbuildAccounts: RsbuildBankAccountView[];
  companiesStop?: OmieReadStop | null;
  accountsStop?: OmieReadStop | null;
}): ConnectionView {
  const accounts = [...input.accounts].sort((left, right) =>
    Number(left.inactive) - Number(right.inactive) ||
    left.natureOrder - right.natureOrder ||
    left.description.localeCompare(right.description, "pt-BR")
  );
  return {
    status: "connected",
    checkedAt: input.checkedAt,
    latencyMs: Math.max(0, Math.round(input.latencyMs)),
    company: pickPrimaryCompany(input.companies),
    companyCount: input.companies.length,
    accounts,
    activeCount: accounts.filter((account) => !account.inactive).length,
    inactiveCount: accounts.filter((account) => account.inactive).length,
    crosswalk: crosswalkBankAccounts(accounts, input.rsbuildAccounts),
    companiesStop: input.companiesStop ?? null,
    accountsStop: input.accountsStop ?? null,
    readOnly: true,
  };
}

export function titlesView(period: OmieMonthPeriod, payables: TitleReport, receivables: TitleReport): TitlesView {
  return {
    period,
    filterNote: OMIE_PERIOD_FILTER_NOTE,
    payables,
    receivables,
    readOnly: true,
  };
}
