export type AccountDisplaySource = {
  institution?: string | null;
  name?: string | null;
  bank_code?: string | null;
  branch_id?: string | null;
  external_reference?: string | null;
};

const digits = (value?: string | null) => (value ?? "").replace(/\D/g, "");

/**
 * Rótulo de conta a partir da identidade persistida. Contas criadas pela
 * importação OFX guardam agência+conta concatenadas em external_reference
 * (ex.: 7421994257) e branch_id nulo; a conta mapeada irmã do mesmo banco
 * (ag. 7421 · conta 99425-7) prova a separação — sem inventar agência.
 * Zeros à esquerda de preenchimento OFX (00085887641) não são exibidos
 * quando a irmã mapeada prova a forma curta (588764-1).
 */
export function accountDisplayLabel(
  bankName: string | undefined,
  account: AccountDisplaySource | null | undefined,
  siblings: AccountDisplaySource[] = []
): string | undefined {
  const bank = bankName?.trim() || account?.institution?.trim() || undefined;
  if (!account) return bank;
  let branch = account.branch_id?.trim() || undefined;
  let reference = account.external_reference?.trim() || undefined;

  if (reference && (!branch || /^0+\d/.test(reference))) {
    const refDigits = digits(reference);
    const sibling = siblings.find((candidate) => {
      if (candidate === account) return false;
      const sameBank =
        digits(candidate.bank_code) !== "" &&
        digits(candidate.bank_code).replace(/^0+/, "") ===
          digits(account.bank_code).replace(/^0+/, "");
      if (!sameBank || !candidate.branch_id || !candidate.external_reference) return false;
      const joined = digits(candidate.branch_id) + digits(candidate.external_reference);
      const accountDigits = digits(candidate.external_reference);
      // OFX também concatena com zeros/fragmento de agência antes da conta
      // (00085887641 = preenchimento + 5887641 da conta 588764-1).
      return joined === refDigits || refDigits.endsWith(accountDigits);
    });
    if (sibling) {
      branch = branch ?? sibling.branch_id?.trim() ?? undefined;
      reference = sibling.external_reference?.trim() ?? reference;
    }
  }

  const parts = [
    bank,
    branch ? `ag. ${branch}` : null,
    reference
      ? `conta ${reference}`
      : account.name && account.name !== bank
        ? account.name
        : null
  ].filter(Boolean);
  return parts.join(" · ") || undefined;
}
