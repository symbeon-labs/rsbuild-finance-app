import { parseCsv, parseOfx, type FinancialRecord } from "./finance";
import { isPdfText, PDF_STATEMENT_REFUSAL } from "./import-validation";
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
// Duplicado exige identidade forte (FITID + data + valor + direção, banco
// compatível) ou a tupla exata sem FITID; repetição dentro do arquivo conta.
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
  const seenInFile = new Set<string>();
  let duplicateCount = 0;
  for (const record of pending) {
    const fitid = fitidKey(record);
    const tuple = tupleKey(record);
    const fileKey = fitid || tuple;
    // Com FITID, só o FITID decide: tupla igual com FITID diferente é
    // ocorrência nova (ex.: tarifas repetidas), não duplicado.
    const alreadyImported = fitid
      ? (byFitid.get(fitid) ?? []).some(other => bankCompatible(record, other))
      : (byTuple.get(tuple) ?? []).some(other => bankCompatible(record, other));
    if (alreadyImported || seenInFile.has(fileKey)) duplicateCount += 1;
    seenInFile.add(fileKey);
  }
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
  // P-06: PDF disfarçado de OFX/CSV — só a recusa orientada, sem culpar
  // banco ou pasta (o operador exporta o OFX, não cadastra conta).
  if (isPdfText(input.text)) return { ok: false, errors: [PDF_STATEMENT_REFUSAL], preview };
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
  // Sem movimento reconhecido não há banco para mapear: orientar o arquivo,
  // não mandar cadastrar conta (ex.: PDF renomeado, OFX vazio/corrompido).
  if (!preview.count) return { ok: false, error: "Nenhum movimento reconhecido no arquivo. Confira se é um extrato OFX/CSV válido exportado pelo banco — PDF não importa movimentos. Nada foi importado." };
  const bank = mappedBanks.find(b => bankMatchesFolder(preview.bankName, b) || (preview.bankCode && bankMatchesFolder(preview.bankCode, b)));
  if (!bank) return { ok: false, error: `Banco ${preview.bankName} não mapeado neste workspace. Cadastre a conta antes de arquivar — nenhuma pasta foi inventada.` };
  return { ok: true, bank, month: preview.competence };
}
