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
 * (e.g. Itaú daily 20261103001 or Safra 11031) do not collide across distinct accounts or CNPJs.
 */
export function buildOfxDeduplicationIdentity(params: {
  institutionCode?: string | null;
  institutionName?: string | null;
  branchId?: string | null;
  accountNumber?: string | null;
  sourceRecordId: string;
  date: string;
  amountMinor: number;
  direction: string;
}): string {
  const scope = [
    params.institutionCode?.trim() || params.institutionName?.trim().toLowerCase() || "unknown",
    params.branchId?.trim() || "",
    params.accountNumber?.trim() || ""
  ].join("|");
  return `ofx:${scope}:${params.sourceRecordId.trim()}:${params.date}:${params.amountMinor}:${params.direction}`;
}
