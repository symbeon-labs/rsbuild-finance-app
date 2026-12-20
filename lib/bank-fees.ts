/**
 * Identificação de taxas bancárias no extrato.
 * Classificar não é conferir: a conferência usa bank_fee_schedules
 * (taxa esperada por instituição/operação) contra o valor cobrado.
 */
export type BankFeeIdentification = {
  institutionCode: string;
  institutionName: string;
  operation: string;
  label: string;
};

const RULES: Array<{ pattern: RegExp; fee: BankFeeIdentification }> = [
  {
    pattern: /^TAR PIX QR CODE SAFRAPAY/i,
    fee: { institutionCode: "886", institutionName: "SafraPay", operation: "pix_qr_code", label: "Taxa PIX QR Code SafraPay" },
  },
  {
    pattern: /^TAR PIX QR LIQ BOLECODE ITAU/i,
    fee: { institutionCode: "341", institutionName: "Itaú Unibanco", operation: "pix_qr_bolecode", label: "Taxa PIX QR BoleCode Itaú" },
  },
  {
    pattern: /TARIFA.*(SAFRA|SAFRAPAY)/i,
    fee: { institutionCode: "422", institutionName: "Banco Safra", operation: "tarifa_conta", label: "Tarifa de conta Safra" },
  },
  {
    pattern: /TARIFA.*ITAU/i,
    fee: { institutionCode: "341", institutionName: "Itaú Unibanco", operation: "tarifa_conta", label: "Tarifa de conta Itaú" },
  },
  {
    pattern: /^(TAR|TAXA|TARIFA)\b/i,
    fee: { institutionCode: "000", institutionName: "Instituição não identificada", operation: "tarifa_generica", label: "Tarifa bancária" },
  },
];

export function identifyBankFee(description: string | null | undefined): BankFeeIdentification | null {
  const text = (description ?? "").trim();
  if (!text) return null;
  for (const rule of RULES) {
    if (rule.pattern.test(text)) return rule.fee;
  }
  return null;
}

export type BankFeeSchedule = {
  institutionCode: string;
  operation: string;
  feeKind: "fixed" | "percent" | "percent_with_cap" | "observed";
  feeAmountMinor: number | null;
  feePercent: number | null;
  feeCapMinor: number | null;
};

/** Taxa esperada em centavos; null quando a regra é só observada (sem contrato). */
export function expectedFeeMinor(schedule: BankFeeSchedule, baseAmountMinor: number): number | null {
  if (schedule.feeKind === "fixed") return schedule.feeAmountMinor;
  if (schedule.feeKind === "observed" || schedule.feePercent == null) return null;
  const percentFee = Math.round((baseAmountMinor * schedule.feePercent) / 100);
  if (schedule.feeKind === "percent_with_cap" && schedule.feeCapMinor != null) {
    return Math.min(percentFee, schedule.feeCapMinor);
  }
  return percentFee;
}
