import { parseCsv, parseOfx } from "./finance";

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
  const b = norm(bankName), f = norm(folderBank);
  if (f === "BNB") return b.includes("NORDESTE") || b.includes("BNB");
  if (f === "OMIE.CASH") return b.includes("OMIE") || b.includes("FITBANK");
  if (f === "ITAU") return b.includes("ITAU");
  return b.includes(f) || f.includes(b);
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
    competence: dates[0]?.slice(0, 7),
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
    errors.push("Arquivo duplicado: este extrato já foi recebido nesta organização (mesmo hash).");
  const dup = preview.identities.filter(id => input.existingIdentities?.includes(id));
  if (dup.length) errors.push(`Movimentos duplicados: ${dup.length} lançamento(s) já importados (mesma identidade).`);
  return { ok: errors.length === 0, errors, preview };
}

export function routeStatementToFolder(preview: ImportPreview, mappedBanks: string[]): { ok: boolean; bank?: string; month?: string; error?: string } {
  const bank = mappedBanks.find(b => bankMatchesFolder(preview.bankName, b) || (preview.bankCode && bankMatchesFolder(preview.bankCode, b)));
  if (!bank) return { ok: false, error: `Banco ${preview.bankName} não mapeado neste workspace. Cadastre a conta antes de arquivar — nenhuma pasta foi inventada.` };
  return { ok: true, bank, month: preview.competence };
}
