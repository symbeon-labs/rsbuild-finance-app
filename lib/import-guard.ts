import { parseCsv, parseOfx, type FinancialRecord } from "./finance";
import { canonicalBankFolder } from "./document-bank-folder";
import { statementCompetence } from "./document-month-folder";

export type ImportPreview = {
  bankName: string; bankCode?: string; accountId?: string;
  periodStart?: string; periodEnd?: string; competence?: string;
  count: number; totalIn: number; totalOut: number; net: number;
  identities: string[];
};
export type GuardResult = { ok: boolean; errors: string[]; preview: ImportPreview };

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
export function bankMatchesFolder(bankName: string, folderBank: string): boolean {
  if (!folderBank || folderBank === "Outros documentos") return true;
  // Nome ou código (0004, 341, 077...) resolvem para a mesma pasta canônica;
  // substring solta não casa ("interno" não é Inter, conta não é código).
  const bank = canonicalBankFolder(bankName);
  const folder = canonicalBankFolder(folderBank);
  if (bank && folder && bank === folder) return true;
  const b = norm(bankName), f = norm(folderBank);
  return b === f;
}

export type ImportPreviewSummary = {
  total: number; newCount: number; duplicateCount: number; allDuplicates: boolean;
};

const amountMinor = (amount: number) => Math.round(amount * 100);
const bankCodeKey = (record: FinancialRecord) =>
  record.bankCode ? record.bankCode.replace(/\D/g, "").replace(/^0+/, "") : "";
const descriptionKey = (record: FinancialRecord) =>
  norm(record.description).replace(/\s+/g, " ").trim();

// Prévia honesta: quantos movimentos do arquivo já estão importados.
// Duplicado por identidade forte (FITID + data + valor + direção, banco
// compatível) ou por conteúdo exato (data + valor + direção + descrição)
// quando o banco desloca o FITID entre exportações (Safra provado).
// Casamento multiset em duas passadas: FITID exato primeiro, conteúdo
// depois; cada movimento já importado satisfaz uma única ocorrência do
// arquivo, então repetido legítimo além da contagem existente segue novo.
export function summarizeImportPreview(
  pending: FinancialRecord[],
  existing: FinancialRecord[]
): ImportPreviewSummary {
  const byFitid = new Map<string, FinancialRecord[]>();
  const byTuple = new Map<string, FinancialRecord[]>();
  const fitidKey = (r: FinancialRecord) =>
    r.sourceRecordId ? `${norm(r.sourceRecordId).trim()}|${r.date}|${amountMinor(r.amount)}|${r.direction}` : "";
  const tupleKey = (r: FinancialRecord) =>
    `${r.date}|${amountMinor(r.amount)}|${r.direction}|${descriptionKey(r)}`;
  for (const record of existing) {
    const fitid = fitidKey(record);
    if (fitid) byFitid.set(fitid, [...(byFitid.get(fitid) ?? []), record]);
    const tuple = tupleKey(record);
    byTuple.set(tuple, [...(byTuple.get(tuple) ?? []), record]);
  }
  const bankCompatible = (a: FinancialRecord, b: FinancialRecord) => {
    const [ca, cb] = [bankCodeKey(a), bankCodeKey(b)];
    return !ca || !cb || ca === cb;
  };
  const consumed = new Set<FinancialRecord>();
  const take = (pool: FinancialRecord[] | undefined, record: FinancialRecord) => {
    const match = (pool ?? []).find(other => !consumed.has(other) && bankCompatible(record, other));
    if (match) consumed.add(match);
    return Boolean(match);
  };
  const duplicate = new Array<boolean>(pending.length).fill(false);
  const seenFitidInFile = new Set<string>();
  // Passada 1: FITID exato (e repetição do mesmo FITID dentro do arquivo).
  pending.forEach((record, index) => {
    const fitid = fitidKey(record);
    if (!fitid) return;
    if (seenFitidInFile.has(fitid) || take(byFitid.get(fitid), record)) duplicate[index] = true;
    seenFitidInFile.add(fitid);
  });
  // Passada 2: conteúdo exato para o restante — FITID deslocado não cria
  // movimento novo se data/valor/direção/descrição já estão na base.
  const seenTupleWithoutFitid = new Set<string>();
  pending.forEach((record, index) => {
    if (duplicate[index]) return;
    const tuple = tupleKey(record);
    if (!fitidKey(record) && seenTupleWithoutFitid.has(tuple)) { duplicate[index] = true; return; }
    if (!fitidKey(record)) seenTupleWithoutFitid.add(tuple);
    if (take(byTuple.get(tuple), record)) duplicate[index] = true;
  });
  const duplicateCount = duplicate.filter(Boolean).length;
  const total = pending.length;
  const newCount = total - duplicateCount;
  return { total, newCount, duplicateCount, allDuplicates: total > 0 && newCount === 0 };
}

export function inspectStatement(fileName: string, text: string): ImportPreview {
  const parsed = fileName.toLowerCase().endsWith(".ofx") ? parseOfx(text, fileName) : parseCsv(text, fileName);
  const dates = parsed.records.map(r => r.date).sort();
  const totalIn = parsed.records.filter(r => r.direction === "entrada").reduce((a, r) => a + r.amount, 0);
  const totalOut = parsed.records.filter(r => r.direction === "saída").reduce((a, r) => a + r.amount, 0);
  return {
    bankName: parsed.metadata?.bankName ?? parsed.records[0]?.bankName ?? "Banco não identificado",
    bankCode: parsed.metadata?.bankId ?? parsed.records[0]?.bankCode,
    accountId: parsed.metadata?.accountId ?? parsed.records[0]?.accountId,
    periodStart: dates[0], periodEnd: dates[dates.length - 1],
    competence: statementCompetence(dates),
    count: parsed.records.length, totalIn, totalOut, net: totalIn - totalOut,
    identities: parsed.records.map(r => r.sourceRecordId ?? `${r.date}|${r.amount}|${r.direction}|${r.description}`)
  };
}

export function guardStatementImport(input: {
  fileName: string; text: string; folderBank: string; folderMonth: string;
  fileSha256?: string; existingSha256?: string[]; existingIdentities?: string[];
}): GuardResult {
  const preview = inspectStatement(input.fileName, input.text);
  const errors: string[] = [];
  if (!preview.count) errors.push("Nenhum movimento reconhecido no arquivo. Confira se é um extrato OFX/CSV válido.");
  if (!bankMatchesFolder(preview.bankName, input.folderBank))
    errors.push(`Banco divergente: o arquivo é do ${preview.bankName}, mas a pasta destino é ${input.folderBank}. Mova para a pasta correta.`);
  const months = new Set([preview.periodStart?.slice(0, 7), preview.periodEnd?.slice(0, 7)].filter(Boolean));
  if (preview.count && !months.has(input.folderMonth))
    errors.push(`Competência divergente: o extrato cobre ${preview.periodStart} a ${preview.periodEnd}, mas a pasta é ${input.folderMonth}.`);
  if (input.fileSha256 && input.existingSha256?.includes(input.fileSha256))
    errors.push(`Arquivo já arquivado nesta organização (mesmo hash): 0 documento novo, ${preview.count} movimento(s) já importado(s).`);
  const dup = preview.identities.filter(id => input.existingIdentities?.includes(id));
  if (dup.length) errors.push(`Movimentos duplicados: ${dup.length} lançamento(s) já importados (mesma identidade).`);
  return { ok: errors.length === 0, errors, preview };
}

export function routeStatementToFolder(preview: ImportPreview, mappedBanks: string[]): { ok: boolean; bank?: string; month?: string; error?: string } {
  const bank = mappedBanks.find(b => bankMatchesFolder(preview.bankName, b) || (preview.bankCode && bankMatchesFolder(preview.bankCode, b)));
  if (!bank) return { ok: false, error: `Banco ${preview.bankName} não mapeado neste workspace. Cadastre a conta antes de arquivar — nenhuma pasta foi inventada.` };
  return { ok: true, bank, month: preview.competence };
}
