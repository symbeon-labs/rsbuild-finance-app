export type BankMovementInput = {
  accountId?: string;
  bankName?: string;
  amount: number;
};

export type BankMovementDistributionItem = {
  accountId: string | null;
  bank: string;
  count: number;
  total: number;
};

/**
 * Groups imported bank movements only by their persisted financial account ID.
 * Bank names are presentation labels, never identity fallbacks.
 */
export function buildBankMovementDistribution(
  records: BankMovementInput[]
): BankMovementDistributionItem[] {
  const groups = new Map<string, BankMovementDistributionItem>();

  for (const record of records) {
    const accountId = record.accountId?.trim() || null;
    const key = accountId ?? "unidentified";
    const label = accountId
      ? record.bankName?.trim() || "Conta cadastrada"
      : "Conta não identificada";

    const current = groups.get(key);
    if (current) {
      current.count += 1;
      current.total += record.amount;
    } else {
      groups.set(key, {
        accountId,
        bank: label,
        count: 1,
        total: record.amount
      });
    }
  }

  return [...groups.values()].sort((a, b) => b.total - a.total);
}
