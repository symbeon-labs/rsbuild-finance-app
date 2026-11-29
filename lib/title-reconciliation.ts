export type TitleDirection = "receivable" | "payable";
export type TitleCandidate = {
  id?: string;
  direction: TitleDirection;
  documentNumber?: string | null;
  counterparty: string;
  counterpartyDocument?: string | null;
  dueDate: string;
  amountMinor: number;
};
export type ExistingTitle = TitleCandidate & { id: string };
export type ReconciliationStatus = "exact" | "divergent" | "probable" | "ambiguous" | "new" | "duplicate_in_file";
export type TitleReconciliationResult = {
  inputIndex: number;
  status: ReconciliationStatus;
  matchedTitleIds: string[];
  reason: string;
  differences: string[];
};
export type ReconciliationSummary = Record<ReconciliationStatus, number>;

function normalizeText(value: string | null | undefined): string {
  return (value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR").replace(/[^a-z0-9]+/g, " ").trim()
    .replace(/\b(ltda|limitada|sa|s a|eireli|me|epp| sociedade anonima)\b/g, "")
    .replace(/\s+/g, " ").trim();
}
function normalizeDocument(value: string | null | undefined): string | null {
  const raw = (value ?? "").trim();
  if (!raw || /^(n\/?d|nd|na|n\.?a\.?|s\/?n|sem documento|-)$/i.test(raw)) return null;
  let normalized = raw.toLocaleLowerCase("pt-BR").replace(/[^a-z0-9]/g, "");
  if (/^\d+$/.test(normalized)) normalized = normalized.replace(/^0+(?=\d)/, "");
  return normalized || null;
}
function cents(value: number): number { return Math.round(value); }
function fingerprint(title: TitleCandidate): string {
  return [title.direction, normalizeText(title.counterparty), normalizeDocument(title.documentNumber) ?? "",
    title.dueDate, cents(title.amountMinor)].join("|");
}
function differences(input: TitleCandidate, existing: ExistingTitle): string[] {
  const result: string[] = [];
  if (cents(input.amountMinor) !== cents(existing.amountMinor)) result.push("valor");
  if (input.dueDate !== existing.dueDate) result.push("vencimento");
  if (normalizeText(input.counterparty) !== normalizeText(existing.counterparty)) result.push("contraparte");
  if (normalizeDocument(input.documentNumber) !== normalizeDocument(existing.documentNumber)) result.push("documento");
  return result;
}
export function reconcileTitles(imported: TitleCandidate[], existing: ExistingTitle[]): {
  results: TitleReconciliationResult[]; summary: ReconciliationSummary
} {
  const summary: ReconciliationSummary = { exact: 0, divergent: 0, probable: 0, ambiguous: 0, new: 0, duplicate_in_file: 0 };
  const seen = new Map<string, number>();
  const results = imported.map((input, inputIndex): TitleReconciliationResult => {
    const key = fingerprint(input);
    if (seen.has(key)) {
      const result = { inputIndex, status: "duplicate_in_file" as const, matchedTitleIds: [], reason: `Repete o título da linha importada ${seen.get(key)! + 1}.`, differences: [] };
      summary[result.status]++;
      return result;
    }
    seen.set(key, inputIndex);

    const scoped = existing.filter(row => row.direction === input.direction);
    const doc = normalizeDocument(input.documentNumber);
    const party = normalizeText(input.counterparty);
    const documentCandidates = doc
      ? scoped.filter(row => normalizeDocument(row.documentNumber) === doc)
      : [];
    const sameDocumentParty = documentCandidates.filter(row => normalizeText(row.counterparty) === party);
    const exact = sameDocumentParty.filter(row => row.dueDate === input.dueDate && cents(row.amountMinor) === cents(input.amountMinor));
    if (exact.length === 1) {
      const result = { inputIndex, status: "exact" as const, matchedTitleIds: [exact[0].id], reason: "Documento, contraparte, vencimento e valor coincidem.", differences: [] };
      summary[result.status]++; return result;
    }
    if (exact.length > 1) {
      const result = { inputIndex, status: "ambiguous" as const, matchedTitleIds: exact.map(row => row.id), reason: "Mais de um registro satisfaz todos os critérios de correspondência.", differences: [] };
      summary[result.status]++; return result;
    }
    if (!sameDocumentParty.length && documentCandidates.length) {
      const candidates = documentCandidates.map(row => ({ row, diff: differences(input, row) }));
      const bestCount = Math.min(...candidates.map(item => item.diff.length));
      const best = candidates.filter(item => item.diff.length === bestCount);
      const status = best.length > 1 ? "ambiguous" as const : "divergent" as const;
      const result = { inputIndex, status, matchedTitleIds: best.map(item => item.row.id),
        reason: status === "ambiguous"
          ? "O documento informado existe em múltiplas contrapartes; requer revisão."
          : "O documento existe, mas a contraparte ou outros campos divergem.",
        differences: [...new Set(best.flatMap(item => item.diff))] };
      summary[result.status]++; return result;
    }
    if (sameDocumentParty.length) {
      const candidates = sameDocumentParty.map(row => ({ row, diff: differences(input, row) }));
      const bestCount = Math.min(...candidates.map(item => item.diff.length));
      const best = candidates.filter(item => item.diff.length === bestCount);
      const status = best.length > 1 ? "ambiguous" as const : "divergent" as const;
      const result = { inputIndex, status, matchedTitleIds: best.map(item => item.row.id),
        reason: status === "ambiguous" ? "Documento e contraparte apontam para múltiplos registros." : "Documento e contraparte coincidem, mas há divergência nos demais campos.",
        differences: [...new Set(best.flatMap(item => item.diff))] };
      summary[result.status]++; return result;
    }
    if (!doc) {
      const fallback = scoped.filter(row => normalizeText(row.counterparty) === party &&
        row.dueDate === input.dueDate && cents(row.amountMinor) === cents(input.amountMinor));
      if (fallback.length === 1) {
        const result = { inputIndex, status: "probable" as const, matchedTitleIds: [fallback[0].id],
          reason: "Contraparte, vencimento e valor coincidem; documento de origem ausente ou não confiável.", differences: ["documento"] };
        summary[result.status]++; return result;
      }
      if (fallback.length > 1) {
        const result = { inputIndex, status: "ambiguous" as const, matchedTitleIds: fallback.map(row => row.id),
          reason: "Correspondência sem documento encontrou múltiplos registros.", differences: ["documento"] };
        summary[result.status]++; return result;
      }
    }
    const result = { inputIndex, status: "new" as const, matchedTitleIds: [], reason: "Nenhum registro compatível encontrado.", differences: [] };
    summary[result.status]++; return result;
  });
  return { results, summary };
}
