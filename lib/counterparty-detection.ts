import { isValidBrazilianDocument, normalizeDocument } from "./brazilian-documents";

/**
 * Detecção de contrapartes financeiras ainda não registradas em
 * organization_relationships. Fontes V1: títulos a receber e a pagar
 * importados (Omie/planilhas). Extratos bancários entram em versão futura
 * porque a descrição livre é ruidosa para identificação de entidade.
 */

export type CounterpartySource = {
  name: string;
  document?: string | null;
  /** "receivable" sugere classificação "cliente"; "payable" sugere "fornecedor". */
  direction: "receivable" | "payable";
};

export type RegisteredParty = {
  legal_name?: string | null;
  trade_name?: string | null;
  document?: string | null;
};

export type PendingCounterparty = {
  /** Nome canônico exibido (o mais frequente observado nos títulos). */
  name: string;
  /** Documento normalizado quando presente; null caso contrário. */
  document: string | null;
  occurrences: number;
  receivableCount: number;
  payableCount: number;
  suggestedType: "cliente" | "fornecedor" | "outros";
};

const CORPORATE_SUFFIXES = new Set([
  "ltda", "eireli", "me", "epp", "mei", "sa", "ss", "sc", "sl",
  "cia", "companhia", "industria", "comercio", "alimentos", "distribuidora"
]);

const GENERIC_NAME_PATTERN = /não identificad|nao identificad|desconhecid|não informado|nao informado|teste|exemplo|cliente generico|fornecedor generico/i;
const EMBEDDED_DOC_PREFIX = /^\s*(\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}|\d{3}\.?\d{3}\.?\d{3}-?\d{2})\s+/;

function stripAccents(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/** Normaliza nome para comparação: minúsculas, sem acento, sem pontuação/sufixos societários. */
export function normalizePartyName(value: string): string {
  const cleaned = stripAccents(value)
    .toLowerCase()
    .replace(EMBEDDED_DOC_PREFIX, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const tokens = cleaned.split(" ").filter(Boolean);
  while (tokens.length > 1 && CORPORATE_SUFFIXES.has(tokens[tokens.length - 1])) tokens.pop();
  return tokens.join(" ");
}

/** Extrai CPF/CNPJ de um campo de nome ou documento. Retorna null quando não há padrão documental. */
export function extractDocumentCandidate(...candidates: Array<string | null | undefined>): string | null {
  for (const candidate of candidates) {
    if (!candidate) continue;
    const embedded = candidate.match(EMBEDDED_DOC_PREFIX);
    const raw = embedded ? embedded[1] : candidate;
    const normalized = normalizeDocument(raw);
    if (normalized.length !== 11 && normalized.length !== 14) continue;
    // Exige dígitos verificadores válidos para não transformar sequências numéricas
    // incidentais de nomes/documentos malformados em identificadores de contraparte.
    if (isValidBrazilianDocument(normalized)) return normalized;
  }
  return null;
}

function isPlausibleName(name: string): boolean {
  const trimmed = name.trim();
  if (trimmed.length < 3) return false;
  if (GENERIC_NAME_PATTERN.test(trimmed)) return false;
  if (!/[a-zA-ZÀ-ÿ]/.test(trimmed)) return false;
  return true;
}

/**
 * Cruza contrapartes observadas em títulos com o cadastro de relacionamentos.
 * Retorna apenas as que não possuem correspondente (por documento ou nome normalizado).
 */
export function detectPendingCounterparties(
  sources: CounterpartySource[],
  registered: RegisteredParty[],
  options: { maxResults?: number } = {}
): PendingCounterparty[] {
  const maxResults = options.maxResults ?? 100;

  const registeredDocs = new Set<string>();
  const registeredNames = new Set<string>();
  for (const party of registered) {
    if (party.document) {
      const doc = normalizeDocument(party.document);
      if (doc.length === 11 || doc.length === 14) registeredDocs.add(doc);
    }
    for (const nameField of [party.legal_name, party.trade_name]) {
      if (!nameField) continue;
      const normalized = normalizePartyName(nameField);
      if (normalized) registeredNames.add(normalized);
    }
  }

  const byKey = new Map<string, PendingCounterparty>();

  for (const source of sources) {
    const rawName = source.name?.trim() ?? "";
    if (!isPlausibleName(rawName)) continue;

    const doc = extractDocumentCandidate(source.document, rawName);
    if (doc && registeredDocs.has(doc)) continue;

    const normalizedName = normalizePartyName(rawName);
    if (!normalizedName || registeredNames.has(normalizedName)) continue;

    const key = doc ? `doc:${doc}` : `name:${normalizedName}`;
    const existing = byKey.get(key);

    if (existing) {
      existing.occurrences += 1;
      if (source.direction === "receivable") existing.receivableCount += 1;
      else existing.payableCount += 1;
      if (!existing.document && doc) existing.document = doc;
      continue;
    }

    byKey.set(key, {
      name: rawName,
      document: doc,
      occurrences: 1,
      receivableCount: source.direction === "receivable" ? 1 : 0,
      payableCount: source.direction === "payable" ? 1 : 0,
      suggestedType: source.direction === "receivable" ? "cliente" : source.direction === "payable" ? "fornecedor" : "outros"
    });
  }

  return [...byKey.values()]
    .map((item): PendingCounterparty => ({
      ...item,
      suggestedType: item.receivableCount > 0 && item.payableCount === 0
        ? "cliente"
        : item.payableCount > 0 && item.receivableCount === 0
          ? "fornecedor"
          : "outros"
    }))
    .sort((a, b) => b.occurrences - a.occurrences || a.name.localeCompare(b.name, "pt-BR"))
    .slice(0, maxResults);
}
