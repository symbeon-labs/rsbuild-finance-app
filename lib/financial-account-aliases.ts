export interface FinancialAccountAliasSource {
  id: string;
  name: string;
  institution: string | null;
  bank_code?: string | null;
  external_reference?: string | null;
}

export interface BankTitleSource {
  bankAccount?: string | null;
  amount: number;
}

export interface BankDistributionItem {
  bank: string;
  count: number;
  total: number;
}

export function normalizeBankAlias(value: string): string {
  return value
    .toLocaleLowerCase("pt-BR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

export function looksLikeMonetaryAmount(value: string): boolean {
  return /^-?(?:\d{1,3}(?:[.,]\d{3})+|\d+)[.,]\d{1,2}$/.test(value.replace(/\s/g, ""));
}

/**
 * Distributes titles only when an alias resolves to exactly one active account.
 * Institution and bank-code aliases are intentionally included in the collision
 * index: they may identify a bank, but must never select arbitrarily between
 * multiple wallets belonging to that institution.
 */
export function buildBankDistribution(
  titles: BankTitleSource[],
  financialAccounts: FinancialAccountAliasSource[]
): BankDistributionItem[] {
  const accounts = new Map<string, BankDistributionItem>();
  const aliasOwners = new Map<string, Set<string>>();

  const addAlias = (value: string | null | undefined, accountId: string) => {
    if (typeof value !== "string" || !value.trim()) return;
    const alias = normalizeBankAlias(value);
    if (!alias) return;
    const owners = aliasOwners.get(alias) ?? new Set<string>();
    owners.add(accountId);
    aliasOwners.set(alias, owners);
  };

  for (const account of financialAccounts) {
    const label = account.institution?.trim() || account.name.trim();
    if (label) accounts.set(account.id, { bank: label, count: 0, total: 0 });

    addAlias(account.institution, account.id);
    addAlias(account.name, account.id);
    addAlias(account.bank_code, account.id);
    addAlias(account.external_reference, account.id);
  }

  const unidentified: BankDistributionItem = {
    bank: "Conta não identificada",
    count: 0,
    total: 0
  };

  for (const title of titles) {
    const raw = typeof title.bankAccount === "string" ? title.bankAccount.trim() : "";
    const normalized = raw ? normalizeBankAlias(raw) : "";
    const owners = normalized && !looksLikeMonetaryAmount(raw)
      ? aliasOwners.get(normalized)
      : undefined;
    const accountId = owners?.size === 1 ? owners.values().next().value : undefined;
    const target = accountId ? accounts.get(accountId) : undefined;

    if (target) {
      target.count += 1;
      target.total += title.amount;
    } else {
      unidentified.count += 1;
      unidentified.total += title.amount;
    }
  }

  return [
    ...Array.from(accounts.values()),
    ...(unidentified.count > 0 ? [unidentified] : [])
  ].sort((a, b) => b.total - a.total);
}
