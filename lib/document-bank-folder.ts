// Pasta do banco a partir de nome de arquivo, instituição ou código.
// Nome explícito do banco vence código solto no nome, e código só vale como
// token inteiro: "extrato_interno_bnb.pdf" é BNB (não Inter, de "interno") e
// conta "147042" não é Safra (422) nem BNB (004) por substring.

const norm = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();

const NAME_PATTERNS: Array<[RegExp, string]> = [
  [/\bITAU\b/, "Itaú"],
  [/\bSAFRA\b/, "Safra"],
  [/\bBRADESCO\b/, "Bradesco"],
  [/\bNUBANK\b|\bNU\s+PAGAMENTOS\b/, "Nubank"],
  [/\bBNB\b|\bNORDESTE\b/, "BNB"],
  [/\bLUNE\b/, "Lune"],
  [/\bOMIE(?:\s+CASH)?\b|\bFITBANK\b/, "Omie.CASH"],
  [/\bINTER\b/, "Inter"]
];

const CODE_FOLDERS: Record<string, string> = {
  "341": "Itaú",
  "422": "Safra",
  "77": "Inter",
  "237": "Bradesco",
  "260": "Nubank",
  "4": "BNB",
  "450": "Omie.CASH"
};

export function canonicalBankFolder(text: string): string {
  // Separadores de nome de arquivo (_ - .) viram espaço para a fronteira de
  // palavra enxergar o token do banco: "extrato_interno_bnb.pdf".
  const n = norm(text ?? "").replace(/[^A-Z0-9]+/g, " ");
  let best: { index: number; folder: string } | null = null;
  for (const [pattern, folder] of NAME_PATTERNS) {
    const match = pattern.exec(n);
    if (match && (!best || match.index < best.index)) best = { index: match.index, folder };
  }
  if (best) return best.folder;
  for (const token of n.split(/[^A-Z0-9]+/).filter(Boolean)) {
    if (!/^\d+$/.test(token)) continue;
    const folder = CODE_FOLDERS[token.replace(/^0+/, "") || "0"];
    if (folder) return folder;
  }
  return (text ?? "").trim();
}

export function documentBankFolder(fileName: string, mappedBanks: string[]): string {
  const bank = canonicalBankFolder(fileName);
  return mappedBanks.includes(bank) ? bank : "Outros documentos";
}

/**
 * Pasta só quando o texto identifica um banco conhecido (nome ou código).
 * Texto livre ("Conta principal", nome do arquivo, instituição não
 * catalogada) devolve null: quem chama sinaliza "banco não mapeado" em vez
 * de inventar pasta fantasma a partir do texto.
 */
export function canonicalKnownBankFolder(text: string | null | undefined): string | null {
  const raw = (text ?? "").trim();
  if (!raw) return null;
  const n = norm(raw).replace(/[^A-Z0-9]+/g, " ");
  let best: { index: number; folder: string } | null = null;
  for (const [pattern, folder] of NAME_PATTERNS) {
    const match = pattern.exec(n);
    if (match && (!best || match.index < best.index)) best = { index: match.index, folder };
  }
  if (best) return best.folder;
  for (const token of n.split(/[^A-Z0-9]+/).filter(Boolean)) {
    if (!/^\d+$/.test(token)) continue;
    const folder = CODE_FOLDERS[token.replace(/^0+/, "") || "0"];
    if (folder) return folder;
  }
  return null;
}

/** Rótulo do estado sinalizado — não é pasta, é pendência de mapeamento. */
export const UNMAPPED_BANK_LABEL = "Banco não mapeado";
