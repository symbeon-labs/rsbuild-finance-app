/**
 * Persistence boundary for financial amounts.
 * The workspace works in major currency units (BRL); the database stores integer centavos.
 */
export function majorToMinor(amount: number): number {
  if (!Number.isFinite(amount)) throw new RangeError("Valor monetário inválido.");
  const minor = Math.round((amount + Number.EPSILON) * 100);
  if (!Number.isSafeInteger(minor)) throw new RangeError("Valor excede a precisão segura em centavos.");
  return minor;
}

export function minorToMajor(amountMinor: number): number {
  if (!Number.isSafeInteger(amountMinor)) throw new RangeError("Centavos devem ser um inteiro seguro.");
  return amountMinor / 100;
}

/** Normalize the trusted import RPC row into the API's stable camelCase response contract. */
export function normalizeImportCounts(result: unknown): { insertedCount: number; duplicateCount: number } {
  const row = result && typeof result === "object" ? result as Record<string, unknown> : {};
  const inserted = Number(row.inserted_count ?? 0);
  const duplicate = Number(row.duplicate_count ?? 0);
  return {
    insertedCount: Number.isSafeInteger(inserted) && inserted >= 0 ? inserted : 0,
    duplicateCount: Number.isSafeInteger(duplicate) && duplicate >= 0 ? duplicate : 0
  };
}

/**
 * Builds an account-scoped OFX transaction identity so sequential FITIDs
 * do not collide across distinct accounts or institutions.
 */
export function buildOfxDeduplicationIdentity(params: {
  institutionCode?: string | null;
  institutionName?: string | null;
  institutionIdentificationStatus?: "identified" | "unrecognized" | "missing";
  branchId?: string | null;
  accountNumber?: string | null;
  /** Stable internal account UUID, used only when the source omits its account number. */
  accountScopeId?: string | null;
  sourceRecordId: string;
  date: string;
  amountMinor: number;
  direction: string;
}): string {
  const rawInstitutionCode = params.institutionCode?.trim() || "";
  const canonicalInstitutionCode = /^\d+$/.test(rawInstitutionCode)
    ? rawInstitutionCode.replace(/^0+(?=\d)/, "")
    : rawInstitutionCode.toUpperCase();
  const institution = canonicalInstitutionCode
    || params.institutionName?.trim().toLocaleLowerCase("pt-BR")
    || "unknown";
  const branch = params.branchId?.trim().replace(/[^a-zA-Z0-9]/g, "").toUpperCase() || "";
  const accountNumber = params.accountNumber?.trim().replace(/[^a-zA-Z0-9]/g, "").toUpperCase() || "";
  const accountScope = accountNumber || params.accountScopeId?.trim() || "";
  const scope = [institution, branch, accountScope].join("|");
  return `ofx:${scope}:${params.sourceRecordId.trim()}:${params.date}:${params.amountMinor}:${params.direction}`;
}

export type TransactionIdentityResult =
  | { status: "strong"; strategy: "native_id" | "provider_id"; identity: string; evidence: string[] }
  | { status: "ambiguous"; strategy: "artifact_replay"; identity: string; reason: string; evidence: string[] };

export type TransactionIdentityInput = {
  sourceRecordId?: string | null;
  sourceKind: "ofx" | "csv";
  institutionCode?: string | null;
  institutionName?: string | null;
  institutionIdentificationStatus?: "identified" | "unrecognized" | "missing";
  branchId?: string | null;
  accountNumber?: string | null;
  accountScopeId?: string | null;
  date: string;
  amountMinor: number;
  direction: string;
  description: string;
  /** File SHA-256 and row index are used only to make replay of the same artifact idempotent. */
  artifactSha256: string;
  rowIndex: number;
};

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

/**
 * Canonical transaction identity v2.
 * A stable source identifier, institution and account scope define the identity.
 * Date, amount, direction and description are deliberately excluded: they are
 * mutable transaction attributes and must not turn a corrected FITID into a new
 * movement. They remain available in the persisted record as consistency evidence.
 *
 * Rows without a stable source identifier are ambiguous. Their artifact-replay
 * key only makes replay of the exact same artifact row idempotent; it is not a
 * cross-file transaction identity and must never be interpreted as one.
 */
export function buildCanonicalTransactionIdentity(input: TransactionIdentityInput): TransactionIdentityResult {
  if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor < 0) {
    throw new RangeError("Valor da movimentação inválido para identidade canônica.");
  }
  if (!isValidIsoDate(input.date) || !input.description.trim() || !input.direction.trim()) {
    throw new RangeError("Dados insuficientes para identidade da movimentação.");
  }
  if (!/^[a-f0-9]{64}$/i.test(input.artifactSha256) || !Number.isSafeInteger(input.rowIndex) || input.rowIndex < 0) {
    throw new RangeError("Referência do artefato inválida.");
  }

  const rawCode = input.institutionCode?.trim() ?? "";
  const institutionCode = /^\d+$/.test(rawCode)
    ? rawCode.replace(/^0+(?=\d)/, "")
    : rawCode.toUpperCase();
  const institutionName = input.institutionName?.trim().normalize("NFKC").toLocaleLowerCase("pt-BR") ?? "";
  const institution = input.institutionIdentificationStatus === "identified"
    ? (institutionCode || institutionName)
    : "";
  const branch = input.branchId?.trim().replace(/[^a-zA-Z0-9]/g, "").toUpperCase() ?? "";
  const accountNumber = input.accountNumber?.trim().replace(/[^a-zA-Z0-9]/g, "").toUpperCase() ?? "";
  const accountScope = accountNumber || input.accountScopeId?.trim() || "";
  const sourceRecordId = input.sourceRecordId?.trim().normalize("NFKC") ?? "";

  if (sourceRecordId && institution && accountScope) {
    const strategy = input.sourceKind === "ofx" ? "native_id" : "provider_id";
    // JSON tuple encoding prevents delimiter-containing identifiers from colliding.
    const identity = JSON.stringify([
      "identity:v2", strategy, institution, branch, accountScope, sourceRecordId
    ]);
    return {
      status: "strong",
      strategy,
      identity,
      evidence: [
        strategy === "native_id" ? "source_record_id" : "provider_record_id",
        "institution_scope",
        "account_scope"
      ]
    };
  }

  return {
    status: "ambiguous",
    strategy: "artifact_replay",
    identity: JSON.stringify(["identity:v2:artifact", input.artifactSha256.toLowerCase(), input.rowIndex]),
    reason: !sourceRecordId
      ? "source_record_id_missing"
      : input.institutionIdentificationStatus !== "identified"
        ? "institution_scope_unverified"
        : !institution
          ? "institution_scope_missing"
        : "account_scope_missing",
    evidence: ["artifact_sha256", "source_row_index"]
  };
}
