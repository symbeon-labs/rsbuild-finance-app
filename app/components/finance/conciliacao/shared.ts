"use client";

import { FinancialRecord, OmieRecord, identifyBank } from "@/lib/finance";
import type { ReceivableTitle, ReconciliationMatch, MatchConfidence } from "@/lib/reconciliation";
import type { DeliveryProof } from "@/lib/delivery";

export interface TitleCandidateMatch {
  title: ReceivableTitle;
  confidence: MatchConfidence;
  amountDifference: number;
  notes?: string[];
  evidence?: string[];
}

export interface ReconciliationDecisionHistoryItem {
  id: string;
  financialRecordId: string;
  erpMovementId: string | null;
  erpEvidenceType?: import("@/lib/finance").OmieEvidenceType | null;
  decisionType: "manual_match" | "unmatch" | "erp_match";
  counterpartLabel: string | null;
  justification: string | null;
  actorId: string | null;
  actorName?: string | null;
  actorRole?: string | null;
  actorLabel?: string;
  createdAt: string;
  sequence: string;
  erpMovement: OmieRecord | null;
}

export interface ConciliacaoViewProps {
  organizationId?: string;
  bankRecords: FinancialRecord[];
  omieRecords: OmieRecord[];
  author: string;
  role?: string;
  onRecordsUpdated: (records: FinancialRecord[]) => void;
  onImportOmieRecords?: (records: OmieRecord[]) => void;
  onImportOmieRecordsPersist?: (records: OmieRecord[]) => Promise<void>;
  onImportTitlesFile?: (file: File) => void;
  onReconciliationDecision?: (recordId: string, decisionType: "manual_match" | "unmatch", counterpartLabel?: string, justification?: string, erpMovementId?: string, evidenceType?: import("@/lib/finance").OmieEvidenceType, evidenceTitleIds?: string[]) => Promise<void>;
  /** Decisões em bloco (lote): uma chamada por bloco, refresh uma vez no fim. */
  onReconciliationDecisionsBatch?: (
    decisions: Array<{ recordId: string; counterpartLabel?: string; justification?: string; erpMovementId?: string; evidenceType?: import("@/lib/finance").OmieEvidenceType }>,
    onProgress?: (done: number, total: number) => void
  ) => Promise<void>;
  initialSelectedBankIds?: string[];
  isLoadingBankRecords?: boolean;
  /** Todas as fontes da contagem ainda lendo: indicador não mostra transitório. */
  countsLoading?: boolean;
  // Deep Integration de Títulos Omie (Receber & Pagar)
  titles?: ReceivableTitle[];
  matches?: ReconciliationMatch[];
  matchStats?: {
    ready: ReconciliationMatch[];
    divergent: ReconciliationMatch[];
    pending: ReconciliationMatch[];
    totalReadyAmount: number;
  };
  proofs?: DeliveryProof[];
  onConfirmSettlementInSession?: () => void;
  onConfirmSingleTitleSettlement?: (titleId: string, statementRecordId?: string) => Promise<void>;
  /** Baixa em lote já confirmada na prévia da mesa: item a item, resultado por item. */
  onConfirmBatchTitleSettlements?: (
    items: Array<{ titleId: string; statementRecordId: string }>
  ) => Promise<Array<{ titleId: string; ok: boolean; error?: string }>>;
  onExportBatchSettlement?: () => void;
  onLoadOperationalData?: () => void;
  onSyncOmieTitles?: () => Promise<void> | void;
  isSyncingOmie?: boolean;
  omieApiSyncAvailable?: boolean;
  onAssistantMatchContextChange?: (context: import("@/lib/rubi-context").RubiWorkspaceContext["selectedReconciliation"]) => void;
}

export type BankAccountFilter = {
  key: string;
  bankName: string;
  accountId: string;
};

export const QUICK_JUSTIFICATIONS = [
  "Pagamento exato confirmado",
  "Tarifa bancária inclusa",
  "Compensação de boleto"
] as const;

export function getBankVisualTheme(bankName: string): { accent: string; soft: string; monogram: string } {
  const normalized = bankName.toLowerCase();
  if (normalized.includes("itaú") || normalized.includes("itau")) {
    return { accent: "#EC7000", soft: "rgba(236, 112, 0, 0.14)", monogram: "IT" };
  }
  if (normalized.includes("safra")) {
    return { accent: "#2563EB", soft: "rgba(37, 99, 235, 0.14)", monogram: "SF" };
  }
  if (normalized.includes("bradesco")) {
    return { accent: "#CC092F", soft: "rgba(204, 9, 47, 0.14)", monogram: "BR" };
  }
  if (normalized.includes("santander")) {
    return { accent: "#DC2626", soft: "rgba(220, 38, 38, 0.14)", monogram: "ST" };
  }
  if (normalized.includes("brasil")) {
    return { accent: "#1D4ED8", soft: "rgba(29, 78, 216, 0.14)", monogram: "BB" };
  }
  if (normalized.includes("caixa")) {
    return { accent: "#0284C7", soft: "rgba(2, 132, 199, 0.14)", monogram: "CX" };
  }
  if (normalized.includes("nubank")) {
    return { accent: "#820AD1", soft: "rgba(130, 10, 209, 0.14)", monogram: "NU" };
  }
  if (normalized.includes("inter")) {
    return { accent: "#F97316", soft: "rgba(249, 115, 22, 0.14)", monogram: "IN" };
  }
  if (normalized.includes("cora")) {
    return { accent: "#E11D48", soft: "rgba(225, 29, 72, 0.14)", monogram: "CR" };
  }
  if (normalized.includes("sicoob") || normalized.includes("sicredi")) {
    return { accent: "#059669", soft: "rgba(5, 150, 105, 0.14)", monogram: normalized.includes("sicoob") ? "SC" : "SI" };
  }
  const letters = bankName
    .replace(/[^A-Za-zÀ-ÿ\s]/g, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || "")
    .join("");
  return {
    accent: "var(--accent-action)",
    soft: "var(--rsbuild-terracotta-soft)",
    monogram: letters || "BK"
  };
}

export function formatCompactAccountId(accountId: string): string {
  if (accountId.length <= 18) return accountId;
  return `${accountId.slice(0, 8)}···${accountId.slice(-6)}`;
}

export function getBankAccountIdentity(record: FinancialRecord): BankAccountFilter {
  const resolved = identifyBank(record.bankCode, record.bankName || record.source);
  const bankName =
    resolved.name !== "Instituição Bancária"
      ? resolved.name
      : (record.bankName?.trim() ||
        (record.bankCode ? `Banco ${record.bankCode}` : record.source?.replace(/^OFX\s+/i, "").trim() || "Instituição não identificada"));
  const accountId = record.accountId?.trim() || "sem-conta";
  const key = `${resolved.code !== "0000" ? resolved.code : bankName}::${accountId}`;
  return { key, bankName, accountId };
}

export function matchesSearchTerm(
  query: string,
  fields: Array<string | number | undefined>
): boolean {
  const normalizedQuery = query.trim().toLocaleLowerCase("pt-BR");
  if (!normalizedQuery) return true;
  const numericQuery = normalizedQuery.replace(/[^\d.,-]/g, "");
  return fields.some((field) => {
    if (field === undefined || field === null) return false;
    const text = String(field).toLocaleLowerCase("pt-BR");
    if (text.includes(normalizedQuery)) return true;
    if (numericQuery.length >= 2 && text.replace(/[^\d.,-]/g, "").includes(numericQuery)) return true;
    return false;
  });
}
