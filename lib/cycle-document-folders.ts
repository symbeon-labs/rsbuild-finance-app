import { canonicalKnownBankFolder, UNMAPPED_BANK_LABEL } from "./document-bank-folder";

/**
 * Organização dos documentos do Fechamento no mesmo padrão de pastas da
 * importação de extratos: mês (competência) → banco mapeado → arquivos.
 * O banco vem do vínculo persistido (bank_folder) ou do lote já importado
 * casado por hash — nunca re-derivado do nome do arquivo na leitura.
 * OFX sem banco mapeado é sinalizado, sem pasta inventada. Documento que
 * não é extrato agrupa pela classificação dentro do mês.
 * Hash repetido no mesmo mês aparece uma vez, com a contagem nomeada.
 */

export type CycleFolderDocument = {
  id: string;
  original_filename: string;
  financial_competence: string | null;
  financial_document_role: string | null;
  uploaded_at: string;
  file_sha256?: string | null;
  bank_folder?: string | null;
  bank_account_id?: string | null;
  bank_mapping_status?: "mapped" | "unmapped" | null;
};

export type CycleImportedStatement = {
  bankFolder: string | null;
  accountName: string | null;
  fileSha256: string | null;
  hasOriginalFile: boolean;
  movements: number;
  competence: string;
};

export type CycleFolderEntry<T extends CycleFolderDocument> = {
  document: T;
  /** Conta do lote importado casado por hash (distingue OFX homônimos). */
  accountName: string | null;
  /** Movimentos já na base vindos deste arquivo; null = ainda não importado. */
  importedMovements: number | null;
  alreadyImported: boolean;
  /**
   * OFX sem banco/conta mapeada (ex.: parcial retido, duplicado do já
   * importado): não processa — processar criaria lote sem conta de destino.
   * Só libera depois de cadastrar a conta do banco no workspace.
   */
  unmappedAccount: boolean;
  /** Cópias com o mesmo hash no mês, recolhidas nesta linha. */
  duplicates: number;
};

export type CycleBankFolder<T extends CycleFolderDocument> = {
  bank: string;
  mapped: boolean;
  entries: CycleFolderEntry<T>[];
};

export type CycleMonthFolder<T extends CycleFolderDocument> = {
  month: string;
  banks: CycleBankFolder<T>[];
  total: number;
};

const ROLE_FOLDERS: Record<string, string> = {
  receivable_titles: "Títulos a receber",
  payable_titles: "Títulos a pagar",
  supporting_document: "Documentos de apoio",
};

export function groupCycleDocuments<T extends CycleFolderDocument>(
  documents: T[],
  importedStatements: CycleImportedStatement[]
): CycleMonthFolder<T>[] {
  const statementBySha = new Map<string, CycleImportedStatement>();
  for (const statement of importedStatements) {
    if (statement.fileSha256 && !statementBySha.has(statement.fileSha256)) {
      statementBySha.set(statement.fileSha256, statement);
    }
  }

  const months = new Map<string, Map<string, CycleBankFolder<T>>>();
  const seenSha = new Map<string, CycleFolderEntry<T>>();

  for (const document of documents) {
    const month = (document.financial_competence ?? document.uploaded_at).slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) continue;

    const sha = document.file_sha256?.trim() || null;
    if (sha) {
      const existing = seenSha.get(`${month}:${sha}`);
      if (existing) {
        existing.duplicates += 1;
        continue;
      }
    }

    const statement = sha ? statementBySha.get(sha) : undefined;
    const isStatement = document.financial_document_role === "bank_statement";
    const bank = isStatement
      ? canonicalKnownBankFolder(document.bank_folder) ?? statement?.bankFolder ?? null
      : ROLE_FOLDERS[document.financial_document_role ?? ""] ?? "Documentos";
    const bankLabel = bank ?? UNMAPPED_BANK_LABEL;

    const entry: CycleFolderEntry<T> = {
      document,
      accountName: statement?.accountName ?? null,
      importedMovements: statement ? statement.movements : null,
      alreadyImported: Boolean(statement),
      unmappedAccount: isStatement && !statement &&
        (document.bank_mapping_status === "unmapped" || (bank === null && !document.bank_account_id)),
      duplicates: 0,
    };
    if (sha) seenSha.set(`${month}:${sha}`, entry);

    const banks = months.get(month) ?? new Map<string, CycleBankFolder<T>>();
    months.set(month, banks);
    const folder = banks.get(bankLabel) ?? {
      bank: bankLabel,
      mapped: bank !== null,
      entries: [],
    };
    banks.set(bankLabel, folder);
    folder.entries.push(entry);
  }

  return [...months.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([month, banks]) => {
      const bankFolders = [...banks.values()]
        .map((folder) => ({
          ...folder,
          entries: [...folder.entries].sort((a, b) =>
            (a.accountName ?? "").localeCompare(b.accountName ?? "") ||
            a.document.original_filename.localeCompare(b.document.original_filename)),
        }))
        .sort((a, b) =>
          Number(b.mapped) - Number(a.mapped) || a.bank.localeCompare(b.bank));
      return {
        month,
        banks: bankFolders,
        total: bankFolders.reduce((sum, folder) => sum + folder.entries.length, 0),
      };
    });
}
