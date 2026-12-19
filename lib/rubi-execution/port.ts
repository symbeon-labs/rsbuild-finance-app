export interface CycleSummary {
  pendingRecords: number;
  unclassified: number;
  documentsPending: number;
  proposalsPending: number;
  unclassifiedTruncated?: boolean;
}

export interface MatchExplanation {
  found: boolean;
  status: string;
  confidence: string;
  evidence: string[];
  amountSign: "zero" | "positive" | "negative" | "none";
}

export interface ReconciliationAuditSummary {
  titlesConsidered: number;
  movementsAvailable: number;
  exact: number;
  grouped: number;
  partial: number;
  ambiguous: number;
  probable: number;
  transfersSuggested: number;
  transfersAmbiguous: number;
  truncated: boolean;
}

export interface WritePreview {
  fingerprint: string;
  summary: string;
  preview: Record<string, unknown>;
  payload: unknown;
}

export interface StoredProposal {
  id: string;
  organizationId: string;
  toolName: string;
  capability: string;
  status: string;
  args: Record<string, unknown>;
  payload: unknown;
  inputFingerprint: string;
  payloadHash: string;
  approvalRoles: string[];
  expiresAt: string | null;
  requestedBy: string;
  executionResult: unknown;
}

export interface RubiExecutionPort {
  readonly organizationId: string;
  cycleSummary(month: string): Promise<CycleSummary>;
  unclassified(month: string, limit: number): Promise<{ count: number; truncated: boolean }>;
  ofxDuplicates(month: string): Promise<{ duplicateKeys: number; duplicateRecords: number; truncated: boolean }>;
  reconciliationStatus(month: string): Promise<{ pending: number; reconciled: number; ignored: number }>;
  reconciliationAudit(month: string): Promise<ReconciliationAuditSummary>;
  explainMatch(recordId: string): Promise<MatchExplanation>;
  titlesMissingProof(limit: number): Promise<{ count: number; risks: Record<string, number>; truncated: boolean }>;
  parseOrder(text: string): Promise<{ items: number; boxes: number; confidence: string; unrecognized: number }>;
  fleet(totalBoxes: number): Promise<{ totalBoxes: number; capacity: number; occupancyPercent: number; saturated: boolean }>;
  nfeKey(key: string): Promise<{ valid: boolean }>;
  accessSummary(): Promise<{ roles: Record<string, number>; recentEventTypes: number }>;
  previewClassification(month: string, limit: number): Promise<WritePreview>;
  previewDocuments(limit: number): Promise<WritePreview>;
  previewSettlement(month: string): Promise<WritePreview>;
  applyClassification(input: { proposalId: string; fingerprint: string; payloadHash: string }): Promise<{ summary: string; completed: true }>;
  applyDocuments(payload: unknown): Promise<{ summary: string }>;
  applySettlement(payload: unknown): Promise<{ summary: string; erpWrite: false }>;
  currentPreview(toolName: string, args: Record<string, unknown>, boundPayload?: unknown): Promise<WritePreview>;
  createProposal(input: {
    toolName: string;
    capability: string;
    title: string;
    summary: string;
    args: Record<string, unknown>;
    payload: unknown;
    preview: Record<string, unknown>;
    fingerprint: string;
    payloadHash: string;
    idempotencyKey: string;
    approvalRoles: string[];
    requestedBy: string;
    expiresAt: string;
  }): Promise<{ id: string; reused: boolean }>;
  loadProposal(id: string): Promise<StoredProposal | null>;
  completeProposal(input: {
    id: string;
    decision: "confirm" | "decline";
    fingerprint: string;
    payloadHash: string;
    result: unknown;
    actorId: string;
  }): Promise<{ status: string; idempotent: boolean }>;
  tokensUsedToday(): Promise<number>;
  recordTokens(tokens: number): Promise<void>;
}
