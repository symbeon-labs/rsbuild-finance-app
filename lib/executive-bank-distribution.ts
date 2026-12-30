export type BankMovementInput = {
  accountId?: string;
  bankName?: string;
  accountLabel?: string;
  branchId?: string;
  direction?: string;
  amount: number;
  date?: string;
};

export type BankMovementDistributionItem = {
  accountId: string | null;
  bank: string;
  /** Banco + agência/conta/empresa quando a fonte real traz; nunca só o banco
   * quando há identificador de conta, para contas do mesmo banco não
   * ficarem indistinguíveis. */
  label: string;
  count: number;
  incoming: number;
  outgoing: number;
  balance: number;
  /** Volume movimentado (entradas + saídas). */
  total: number;
  /** Participação inteira no volume; soma das linhas = 100 (maior resto). */
  sharePercent: number;
};

export type BankMovementDistribution = {
  items: BankMovementDistributionItem[];
  count: number;
  incoming: number;
  outgoing: number;
  balance: number;
  total: number;
  periodStart: string | null;
  periodEnd: string | null;
};

function accountLabel(record: BankMovementInput): string {
  const label = record.accountLabel?.trim();
  if (label) return label;
  const bank = record.bankName?.trim() || "Conta cadastrada";
  const branch = record.branchId?.trim();
  return branch ? `${bank} · ag. ${branch}` : bank;
}

/**
 * Groups imported bank movements only by their persisted financial account ID.
 * Bank names are presentation labels, never identity fallbacks. Entradas,
 * saídas e saldo por conta somam o total do bloco — o mesmo recorte dos
 * registros carregados, sem recálculo divergente.
 */
export function buildBankMovementDistribution(
  records: BankMovementInput[]
): BankMovementDistributionItem[] {
  return summarizeBankMovementsByAccount(records).items;
}

export function summarizeBankMovementsByAccount(
  records: BankMovementInput[]
): BankMovementDistribution {
  const groups = new Map<string, BankMovementDistributionItem>();
  let periodStart: string | null = null;
  let periodEnd: string | null = null;

  for (const record of records) {
    const accountId = record.accountId?.trim() || null;
    const key = accountId ?? "unidentified";
    const amount = Number.isFinite(record.amount) ? Math.abs(record.amount) : 0;
    const isOutgoing =
      record.direction === "saída" || record.direction === "saida" || record.amount < 0;

    if (record.date) {
      if (!periodStart || record.date < periodStart) periodStart = record.date;
      if (!periodEnd || record.date > periodEnd) periodEnd = record.date;
    }

    let current = groups.get(key);
    if (!current) {
      current = {
        accountId,
        bank: accountId
          ? record.bankName?.trim() || "Conta cadastrada"
          : "Conta não identificada",
        label: accountId ? accountLabel(record) : "Conta não identificada",
        count: 0,
        incoming: 0,
        outgoing: 0,
        balance: 0,
        total: 0,
        sharePercent: 0
      };
      groups.set(key, current);
    }
    // Rótulo mais completo vence: se um registro posterior traz agência/conta
    // e o primeiro só o banco, a linha passa a identificar a conta.
    if (accountId) {
      const candidate = accountLabel(record);
      if (candidate.length > current.label.length) current.label = candidate;
      if (current.bank === "Conta cadastrada" && record.bankName?.trim()) {
        current.bank = record.bankName.trim();
      }
    }
    current.count += 1;
    if (isOutgoing) current.outgoing += amount;
    else current.incoming += amount;
    current.balance = current.incoming - current.outgoing;
    current.total = current.incoming + current.outgoing;
  }

  const items = [...groups.values()].sort((a, b) => b.total - a.total);
  const grandTotal = items.reduce((sum, item) => sum + item.total, 0);
  if (grandTotal > 0) {
    const exact = items.map((item) => (item.total / grandTotal) * 100);
    items.forEach((item, index) => { item.sharePercent = Math.floor(exact[index]); });
    let remaining = 100 - items.reduce((sum, item) => sum + item.sharePercent, 0);
    const byRemainder = items
      .map((item, index) => ({ item, remainder: exact[index] - Math.floor(exact[index]) }))
      .sort((a, b) => b.remainder - a.remainder);
    for (const { item } of byRemainder) {
      if (remaining <= 0) break;
      item.sharePercent += 1;
      remaining -= 1;
    }
  }
  return {
    items,
    count: items.reduce((sum, item) => sum + item.count, 0),
    incoming: items.reduce((sum, item) => sum + item.incoming, 0),
    outgoing: items.reduce((sum, item) => sum + item.outgoing, 0),
    balance: items.reduce((sum, item) => sum + item.balance, 0),
    total: items.reduce((sum, item) => sum + item.total, 0),
    periodStart,
    periodEnd
  };
}
