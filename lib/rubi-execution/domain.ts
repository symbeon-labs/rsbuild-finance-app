import { isUncategorizedCategory } from "../category-label";
import { evaluateProtestoRisk, isValidNfeKey, type DeliveryProof } from "../delivery";
import {
  suggestBankTitleMatches,
  type BankMovement,
  type FinancialTitle as BankSuggestionTitle
} from "../bank-title-reconciliation";
import { runDreEngine } from "../dre-engine";
import type { FinancialRecord } from "../finance";
import { detectInternalTransfers } from "../internal-transfers";
import { matchFinancialTitlesWithRecords, type FinancialTitle } from "../reconciliation-engine";
import { parseWhatsAppOrderMessage } from "../orders";
import { fingerprintParts } from "./fingerprint";
import type { MatchExplanation, ReconciliationAuditSummary, WritePreview } from "./port";

export const FLEET_CAPACITY_BOXES = 350;

export function isUnclassifiedCategory(category: string | null | undefined): boolean {
  // Fonte única: category-label reconhece também "Sem categoria" e colapsa
  // espaços; predicado próprio subcontava sem-classificação vs a UI.
  return isUncategorizedCategory(category);
}

export function countDuplicateKeys(keys: Array<string | null | undefined>): { duplicateKeys: number; duplicateRecords: number } {
  const counts = new Map<string, number>();
  for (const key of keys) {
    const normalized = key?.trim();
    if (!normalized) continue;
    counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
  }
  let duplicateKeys = 0;
  let duplicateRecords = 0;
  for (const count of counts.values()) {
    if (count > 1) {
      duplicateKeys += 1;
      duplicateRecords += count;
    }
  }
  return { duplicateKeys, duplicateRecords };
}

export function fleetOccupancy(totalBoxes: number): { totalBoxes: number; capacity: number; occupancyPercent: number; saturated: boolean } {
  const capacity = FLEET_CAPACITY_BOXES;
  const occupancyPercent = Math.round((totalBoxes / capacity) * 100);
  return { totalBoxes, capacity, occupancyPercent, saturated: occupancyPercent > 85 };
}

export function explainRecordMatch(input: {
  record: FinancialRecord;
  titles: FinancialTitle[];
  records: FinancialRecord[];
}): MatchExplanation {
  const results = matchFinancialTitlesWithRecords(input.titles, input.records);
  for (const result of results) {
    const candidate = result.candidates.find((item) => item.recordId === input.record.id);
    const chosen = result.record?.id === input.record.id;
    if (!candidate && !chosen) continue;
    const difference = candidate?.amountDifference ?? result.amountDifference;
    return {
      found: true,
      status: result.status,
      confidence: result.confidence,
      evidence: candidate?.evidence ?? [],
      amountSign: difference > 0 ? "positive" : difference < 0 ? "negative" : "zero"
    };
  }
  return { found: false, status: "no_match", confidence: "none", evidence: [], amountSign: "none" };
}

export interface ClassifiableRecord {
  id: string;
  date: string;
  description: string;
  amount: number;
  direction: "entrada" | "saída";
  category: string;
  updatedAt: string;
}

export function previewClassifications(records: ClassifiableRecord[], limit: number): WritePreview {
  const pending = records.filter((record) => isUnclassifiedCategory(record.category)).slice(0, limit);
  const engineRecords: FinancialRecord[] = pending.map((record) => ({
    id: record.id,
    date: record.date,
    description: record.description,
    amount: record.amount,
    direction: record.direction,
    category: record.category || "Não classificado",
    source: "Supabase",
    status: "pendente"
  }));
  const result = runDreEngine(engineRecords);
  const suggestions = result.classifications.filter((item) => item.status === "suggested" && item.account);
  const review = result.classifications.length - suggestions.length;
  const payload = {
    items: suggestions.map((item) => ({
      recordId: item.recordId,
      accountCode: item.account!.code,
      treatment: item.account!.treatment,
      confidence: item.confidence,
      status: item.status,
      reason: item.reason,
      allocations: item.allocations
    }))
  };
  const fingerprint = fingerprintParts(suggestions.map((item) => {
    const source = pending.find((record) => record.id === item.recordId);
    return `${item.recordId}|${source?.updatedAt ?? ""}|${source?.category ?? ""}|${item.account!.code}`;
  }));
  return {
    fingerprint,
    summary: `${suggestions.length} classificação(ões) determinística(s) podem ser propostas. ${review} lançamento(s) continuam em revisão humana e não entram na proposta.`,
    preview: { sugestoes: suggestions.length, revisaoHumana: review },
    payload
  };
}

export interface OpenTitle {
  id: string;
  documentNumber: string;
  counterpartyName: string;
  amount: number;
  dueDate: string;
  proof?: DeliveryProof;
}

export function previewMissingDocuments(titles: OpenTitle[], limit: number): WritePreview {
  const missing = titles.filter((title) => {
    const evaluation = evaluateProtestoRisk(title.proof, { dueDate: title.dueDate });
    return !evaluation.hasCompleteEvidenceMetadata;
  }).slice(0, limit);
  const payload = {
    items: missing.map((title) => {
      const evaluation = evaluateProtestoRisk(title.proof, { dueDate: title.dueDate });
      return { titleId: title.id, risk: evaluation.risk };
    })
  };
  return {
    fingerprint: fingerprintParts(payload.items.map((item) => `${item.titleId}|${item.risk}`)),
    summary: `${payload.items.length} título(s) entram na lista de cobrança documental. Nenhum título é alterado antes da confirmação.`,
    preview: { titulos: payload.items.length },
    payload
  };
}

export function previewSettlementBatch(pairs: Array<{ titleId: string; recordId: string }>): WritePreview {
  return {
    fingerprint: fingerprintParts(pairs.map((pair) => `${pair.titleId}|${pair.recordId}`)),
    summary: `${pairs.length} correspondência(s) única(s) podem compor um lote. A confirmação só registra a proposta: não há escrita no Omie nem baixa automática.`,
    preview: { correspondencias: pairs.length, escritaErp: false },
    payload: { pairs, erpWrite: false }
  };
}

export function summarizeParsedOrder(text: string): { items: number; boxes: number; confidence: string; unrecognized: number } {
  const parsed = parseWhatsAppOrderMessage(text);
  return {
    items: parsed.items.length,
    boxes: parsed.totalBoxes,
    confidence: parsed.confidence,
    unrecognized: parsed.unrecognizedLines.length
  };
}

/**
 * Aggregates bank-to-title match tiers and internal transfer candidates using the workspace's
 * deterministic reconciliation engines without exposing descriptions, counterparties, or raw amounts.
 */
export function auditBankReconciliation(input: {
  movements: BankMovement[];
  titles: BankSuggestionTitle[];
  records: FinancialRecord[];
  truncated?: boolean;
}): ReconciliationAuditSummary {
  const availableMovements = input.movements.filter((movement) => movement.availableMinor > 0);
  const suggestions = suggestBankTitleMatches(input.titles, availableMovements);
  const transfers = detectInternalTransfers(input.records);

  const counts = {
    exact: 0,
    grouped: 0,
    partial: 0,
    ambiguous: 0,
    probable: 0
  };
  for (const suggestion of suggestions) {
    counts[suggestion.status] += 1;
  }

  let transfersSuggested = 0;
  let transfersAmbiguous = 0;
  for (const transfer of transfers) {
    if (transfer.status === "suggested") transfersSuggested += 1;
    else transfersAmbiguous += 1;
  }

  return {
    titlesConsidered: input.titles.length,
    movementsAvailable: availableMovements.length,
    ...counts,
    transfersSuggested,
    transfersAmbiguous,
    truncated: Boolean(input.truncated)
  };
}
