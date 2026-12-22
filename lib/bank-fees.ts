/**
 * Identificação de taxas bancárias no extrato.
 * Classificar não é conferir: a conferência usa bank_fee_schedules
 * (taxa esperada por instituição/operação) contra o valor cobrado.
 *
 * Estado da tabela (governança):
 * - observed: taxa só vista no extrato. NÃO confere — percentual observado
 *   nunca vira regra sem o percentual contratado confirmado.
 * - contracted (source = "contract"): percentual/valor informado na
 *   governança da organização. Só esse estado ativa a conferência
 *   automática; divergência é sinalizada, nunca bloqueia a operação.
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

export type BankFeeScheduleSource = "contract" | "observed" | "manual";

export type BankFeeSchedule = {
  institutionCode: string;
  operation: string;
  feeKind: "fixed" | "percent" | "percent_with_cap" | "observed";
  feeAmountMinor: number | null;
  feePercent: number | null;
  feeCapMinor: number | null;
  /** Origem da regra; ausente/observed/manual nunca confere. */
  source?: BankFeeScheduleSource | null;
};

/**
 * Conferência só com regra contratada completa: source = "contract" e o
 * valor da regra informado (percentual > 0 ou valor fixo). Percentual
 * presente com source observed/manual continua sendo só observação.
 */
export function isContractedSchedule(schedule: BankFeeSchedule): boolean {
  if (schedule.source !== "contract") return false;
  if (schedule.feeKind === "fixed") return schedule.feeAmountMinor != null;
  if (schedule.feeKind === "percent" || schedule.feeKind === "percent_with_cap") {
    return schedule.feePercent != null && schedule.feePercent > 0;
  }
  return false;
}

/** Taxa esperada em centavos; null sem regra contratada (observed não confere). */
export function expectedFeeMinor(schedule: BankFeeSchedule, baseAmountMinor: number): number | null {
  if (!isContractedSchedule(schedule)) return null;
  if (schedule.feeKind === "fixed") return schedule.feeAmountMinor;
  const percentFee = Math.round((baseAmountMinor * (schedule.feePercent ?? 0)) / 100);
  if (schedule.feeKind === "percent_with_cap" && schedule.feeCapMinor != null) {
    return Math.min(percentFee, schedule.feeCapMinor);
  }
  return percentFee;
}

/**
 * Percentual contratado informado na governança: aceita número ou texto
 * pt-BR ("0,99", "0.99", "0,99%"). Válido só > 0 e <= 100, com até 4 casas
 * (numeric(8,4) em bank_fee_schedules). Qualquer outra coisa é null —
 * nunca inventar nem arredondar taxa de contrato em silêncio.
 */
export function parseContractedPercent(input: unknown): number | null {
  let value: number;
  if (typeof input === "number") {
    value = input;
  } else if (typeof input === "string") {
    const text = input.trim().replace(/%$/, "").trim();
    if (!/^\d{1,3}([.,]\d{1,4})?$/.test(text)) return null;
    value = Number(text.replace(",", "."));
  } else {
    return null;
  }
  if (!Number.isFinite(value) || value <= 0 || value > 100) return null;
  if (Math.round(value * 10000) !== value * 10000 && Math.abs(value * 10000 - Math.round(value * 10000)) > 1e-9) return null;
  return Math.round(value * 10000) / 10000;
}

/** Operações de tarifa conhecidas (identificáveis no extrato), sem genérica. */
export const KNOWN_FEE_OPERATIONS: BankFeeIdentification[] = RULES
  .map((rule) => rule.fee)
  .filter((fee) => fee.operation !== "tarifa_generica");

export type FeeScheduleGovernanceRow = {
  institution_code: string;
  institution_name: string;
  operation: string;
  description_pattern: string;
  fee_kind: "percent" | "observed";
  fee_amount_minor: null;
  fee_percent: number | null;
  fee_cap_minor: null;
  source: "contract" | "observed";
  is_active: true;
  notes: string | null;
};

/**
 * Linha de bank_fee_schedules a gravar a partir da governança.
 * feePercent informado -> contracted (percent + source contract).
 * feePercent null -> volta a observed e a conferência desliga.
 * Operação desconhecida ou percentual inválido -> null (não grava nada).
 */
export function buildFeeScheduleGovernanceRow(input: {
  institutionCode: unknown;
  operation: unknown;
  feePercent: unknown;
  notes?: unknown;
}): FeeScheduleGovernanceRow | null {
  const known = KNOWN_FEE_OPERATIONS.find(
    (fee) => fee.institutionCode === input.institutionCode && fee.operation === input.operation
  );
  if (!known) return null;
  const notes =
    typeof input.notes === "string" && input.notes.trim()
      ? input.notes.trim().slice(0, 500)
      : null;
  const base = {
    institution_code: known.institutionCode,
    institution_name: known.institutionName,
    operation: known.operation,
    description_pattern: known.label,
    fee_amount_minor: null,
    fee_cap_minor: null,
    is_active: true as const,
    notes
  };
  if (input.feePercent === null || input.feePercent === "") {
    return { ...base, fee_kind: "observed", fee_percent: null, source: "observed" };
  }
  const feePercent = parseContractedPercent(input.feePercent);
  if (feePercent === null) return null;
  return { ...base, fee_kind: "percent", fee_percent: feePercent, source: "contract" };
}
