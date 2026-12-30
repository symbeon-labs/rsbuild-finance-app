import { canonicalKnownBankFolder } from "./document-bank-folder";

// Extratos já importados como movimentos, refletidos nas pastas de
// Documentos a partir da base: lote de importação + conta (banco persistido
// em financial_accounts.institution/bank_code, nunca re-derivado do nome do
// arquivo). Arquivo original só existe se o hash do lote estiver arquivado
// em organization_documents; sem ele, o extrato aparece como importado sem
// arquivo original — nunca um arquivo inventado, nunca contagem dupla.
//
// Lote 5 (auditoria 2026-12-28): competência é por movimento — lote que
// atravessa meses aparece em cada mês com os movimentos daquele mês, não
// inteiro num mês só. Conta ausente ou instituição não catalogada não vira
// pasta fantasma ("Outros"/texto livre): bankFolder null + estado
// "unmapped" sinalizado para cadastro da conta.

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
  accountId: string | null;
  accountName: string | null;
  institution: string;
  bankCode: string;
  /** Pasta do banco persistido; null = não mapeado (sinalizar, não inventar). */
  bankFolder: string | null;
  bankMappingStatus: "mapped" | "unmapped";
  fileName: string | null;
  fileSha256: string | null;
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
    competence: string;
    movements: number;
    periodStart: string;
    periodEnd: string;
  }>();
  for (const m of input.movements) {
    if (!m.import_batch_id) continue;
    const competence = String(m.transaction_date).slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(competence)) continue;
    const key = `${m.import_batch_id}:${m.account_id ?? ""}:${competence}`;
    const cur = groups.get(key) ?? {
      batchId: m.import_batch_id,
      accountId: m.account_id,
      competence,
      movements: 0,
      periodStart: m.transaction_date,
      periodEnd: m.transaction_date
    };
    cur.movements += 1;
    if (m.transaction_date < cur.periodStart) cur.periodStart = m.transaction_date;
    if (m.transaction_date > cur.periodEnd) cur.periodEnd = m.transaction_date;
    groups.set(key, cur);
  }
  return [...groups.values()]
    .map((g) => {
      const account = g.accountId ? accountById.get(g.accountId) : undefined;
      const batch = batchById.get(g.batchId);
      const institution = account?.institution ?? "";
      const bankCode = account?.bank_code ?? "";
      // Banco da origem persistida (conta mapeada), nunca do nome do arquivo
      // nem do nome livre da conta. Sem banco conhecido: não mapeado.
      const bankFolder = account
        ? canonicalKnownBankFolder(institution) ?? canonicalKnownBankFolder(bankCode)
        : null;
      return {
        batchId: g.batchId,
        accountId: g.accountId,
        accountName: account?.name ?? null,
        institution,
        bankCode,
        bankFolder,
        bankMappingStatus: bankFolder ? "mapped" as const : "unmapped" as const,
        fileName: batch?.original_filename ?? null,
        fileSha256: batch?.file_sha256 ?? null,
        hasOriginalFile: Boolean(batch?.file_sha256 && archived.has(batch.file_sha256)),
        movements: g.movements,
        periodStart: g.periodStart,
        periodEnd: g.periodEnd,
        competence: g.competence
      };
    })
    .sort((a, b) =>
      a.competence.localeCompare(b.competence) ||
      (a.bankFolder ?? "").localeCompare(b.bankFolder ?? "") ||
      (a.accountName ?? "").localeCompare(b.accountName ?? ""));
}
