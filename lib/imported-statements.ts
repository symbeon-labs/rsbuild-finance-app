import { canonicalBankFolder } from "./document-bank-folder";

// Extratos já importados como movimentos, refletidos nas pastas de
// Documentos a partir da base: lote de importação + conta (banco persistido
// em financial_accounts.institution/bank_code, nunca re-derivado do nome do
// arquivo). Arquivo original só existe se o hash do lote estiver arquivado
// em organization_documents; sem ele, o extrato aparece como importado sem
// arquivo original — nunca um arquivo inventado, nunca contagem dupla.

export type StatementMovement = {
  import_batch_id: string | null;
  account_id: string | null;
  transaction_date: string;
};

export type StatementAccount = {
  id: string;
  name: string;
  institution: string | null;
  bank_code: string | null;
};

export type StatementBatch = {
  id: string;
  original_filename: string | null;
  file_sha256: string | null;
};

export type ImportedStatement = {
  batchId: string;
  accountName: string;
  institution: string;
  bankCode: string;
  bankFolder: string;
  fileName: string | null;
  hasOriginalFile: boolean;
  movements: number;
  periodStart: string;
  periodEnd: string;
  competence: string;
};

export function buildImportedStatements(input: {
  movements: StatementMovement[];
  accounts: StatementAccount[];
  batches: StatementBatch[];
  archivedFileSha256: Iterable<string>;
}): ImportedStatement[] {
  const accountById = new Map(input.accounts.map((a) => [a.id, a]));
  const batchById = new Map(input.batches.map((b) => [b.id, b]));
  const archived = new Set(input.archivedFileSha256);
  const groups = new Map<string, {
    batchId: string;
    accountId: string | null;
    movements: number;
    periodStart: string;
    periodEnd: string;
    months: Record<string, number>;
  }>();
  for (const m of input.movements) {
    if (!m.import_batch_id) continue;
    const key = `${m.import_batch_id}:${m.account_id ?? ""}`;
    const cur = groups.get(key) ?? {
      batchId: m.import_batch_id,
      accountId: m.account_id,
      movements: 0,
      periodStart: m.transaction_date,
      periodEnd: m.transaction_date,
      months: {} as Record<string, number>
    };
    cur.movements += 1;
    if (m.transaction_date < cur.periodStart) cur.periodStart = m.transaction_date;
    if (m.transaction_date > cur.periodEnd) cur.periodEnd = m.transaction_date;
    const month = String(m.transaction_date).slice(0, 7);
    cur.months[month] = (cur.months[month] ?? 0) + 1;
    groups.set(key, cur);
  }
  return [...groups.values()]
    .map((g) => {
      const account = g.accountId ? accountById.get(g.accountId) : undefined;
      const batch = batchById.get(g.batchId);
      const institution = account?.institution ?? "";
      const bankCode = account?.bank_code ?? "";
      const competence =
        Object.entries(g.months).sort((x, y) => y[1] - x[1])[0]?.[0] ??
        String(g.periodStart).slice(0, 7);
      return {
        batchId: g.batchId,
        accountName: account?.name ?? "Conta bancária",
        institution,
        bankCode,
        // Banco da origem persistida (conta), não do nome do arquivo.
        bankFolder: canonicalBankFolder(institution || bankCode || account?.name || ""),
        fileName: batch?.original_filename ?? null,
        hasOriginalFile: Boolean(batch?.file_sha256 && archived.has(batch.file_sha256)),
        movements: g.movements,
        periodStart: g.periodStart,
        periodEnd: g.periodEnd,
        competence
      };
    })
    .sort((a, b) => a.competence.localeCompare(b.competence) || a.accountName.localeCompare(b.accountName));
}
