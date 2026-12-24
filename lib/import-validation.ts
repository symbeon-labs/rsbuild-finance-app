export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;

/**
 * Recusa orientada do P-06: PDF de extrato não entra como OFX/CSV.
 * O operador precisa saber o próximo passo (exportar OFX no banco) e
 * que nada foi importado pela metade.
 */
export const PDF_STATEMENT_REFUSAL =
  "Este arquivo é um PDF, não um extrato OFX/CSV. PDF não gera movimentos: " +
  "exporte o extrato em OFX no banco e envie esse arquivo para conciliar. " +
  "Para só arquivar, envie o PDF em Documentos como documento de apoio. Nada foi importado.";

/** Assinatura %PDF- no início do conteúdo (BOM/espaço inicial tolerados). */
export function isPdfContent(bytes: Uint8Array): boolean {
  let offset = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) offset = 3;
  while (offset < bytes.length && (bytes[offset] === 0x20 || bytes[offset] === 0x09 ||
    bytes[offset] === 0x0a || bytes[offset] === 0x0d)) offset += 1;
  return bytes[offset] === 0x25 && bytes[offset + 1] === 0x50 &&
    bytes[offset + 2] === 0x44 && bytes[offset + 3] === 0x46 && bytes[offset + 4] === 0x2d;
}

/** Mesmo reconhecimento sobre o texto já decodificado do arquivo. */
export function isPdfText(text: string): boolean {
  return text.replace(/^\uFEFF/, "").trimStart().startsWith("%PDF-");
}

export function validateImportFile(file: { name: string; size: number }): string | null {
  const extension = file.name.trim().toLowerCase().split(".").pop();
  if (extension === "pdf") return PDF_STATEMENT_REFUSAL;
  if (extension !== "csv" && extension !== "ofx") return "Formato não suportado. Selecione um arquivo CSV ou OFX.";
  if (!Number.isFinite(file.size) || file.size < 1) return "O arquivo está vazio ou possui tamanho inválido.";
  if (file.size > MAX_IMPORT_FILE_BYTES) return "O arquivo excede o limite de 10 MiB.";
  return null;
}

/**
 * Validação de conteúdo da importação de extrato: a extensão não basta.
 * PDF renomeado para .ofx/.csv é recusado aqui, antes de qualquer parser,
 * para não importar nada pela metade nem culpar banco/pasta.
 */
export function validateImportContent(file: { name: string }, bytes: Uint8Array): string | null {
  if (isPdfContent(bytes)) return PDF_STATEMENT_REFUSAL;
  return null;
}
