import { expectedFeeMinor, identifyBankFee, type BankFeeSchedule } from "./bank-fees";
import {
  AGGREGATE_NATURES,
  classifyMovementNature,
  type MovementNature
} from "./movement-nature";

/**
 * Trilha dos agregados: tarifa, resumo de cartão, lote e rendimento não
 * casam título a título. O operador decide por GRUPO (natureza + padrão de
 * descrição + direção + banco/conta), nunca movimento a movimento.
 *
 * Reconhecer um grupo como agregado NÃO é baixa, NÃO confere taxa
 * contratada e NÃO liquida cartão/lote: só tira o grupo da fila título a
 * título e registra a decisão (auditável e reversível). A conferência de
 * verdade continua dependendo da evidência de cada natureza:
 * - tarifa: bank_fee_schedules com taxa contratada (observed não confere);
 * - cartão: liquidação da adquirente;
 * - lote: agrupamento de títulos do lote.
 */

export const AGGREGATE_CATEGORY_PREFIX = "Trilha de agregados";

export type AggregateRecord = {
  id: string;
  description: string;
  /** Valor em reais (positivo; direção separada), como na mesa. */
  amount: number;
  direction: string;
  date: string;
  bankName?: string;
  accountId?: string;
  status?: string;
  category?: string;
};

export type FeeConference =
  | { state: "sem_tabela"; label: string }
  | { state: "observada"; label: string }
  | { state: "percentual_sem_base"; label: string }
  | { state: "confere" | "diverge"; label: string; expectedMinor: number; divergentCount: number };

export type AggregateGroup = {
  key: string;
  nature: MovementNature;
  pattern: string;
  direction: string;
  bankLabel: string;
  recordIds: string[];
  count: number;
  total: number;
  minDate: string;
  maxDate: string;
  /** Transferência interna decide pelo par, não por este grupo. */
  decidableHere: boolean;
  feeConference: FeeConference | null;
  nextEvidence: string;
};

/** Padrão de agrupamento: descrição sem datas/números variáveis. */
export function aggregatePattern(description: string): string {
  return (description ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/\d[\d./-]*/g, "#")
    .replace(/\s+/g, " ")
    .trim();
}

const NEXT_EVIDENCE: Partial<Record<MovementNature, string>> = {
  tarifa_bancaria: "Taxa contratada em bank_fee_schedules",
  resumo_cartao: "Liquidação da adquirente (SafraPay/Rede)",
  lote_pagamento: "Títulos que compõem o lote",
  rendimento: "Extrato da aplicação",
  transferencia_interna: "Par saída/entrada na aba de transferências"
};

export function feeConferenceFor(
  records: AggregateRecord[],
  schedules: BankFeeSchedule[]
): FeeConference | null {
  const identified = records
    .map((record) => identifyBankFee(record.description))
    .find(Boolean);
  if (!identified) return { state: "sem_tabela", label: "Tarifa não identificada — sem tabela" };
  const schedule = schedules.find(
    (item) =>
      item.institutionCode === identified.institutionCode &&
      item.operation === identified.operation
  );
  if (!schedule) {
    return {
      state: "sem_tabela",
      label: `${identified.label}: sem linha em bank_fee_schedules`
    };
  }
  if (schedule.feeKind === "observed") {
    return {
      state: "observada",
      label: `${identified.label}: taxa só observada, sem contrato — não confere`
    };
  }
  if (schedule.feeKind !== "fixed") {
    return {
      state: "percentual_sem_base",
      label: `${identified.label}: taxa percentual exige o valor-base de cada cobrança`
    };
  }
  const expectedMinor = expectedFeeMinor(schedule, 0) ?? 0;
  const divergentCount = records.filter(
    (record) => Math.round(Math.abs(record.amount) * 100) !== expectedMinor
  ).length;
  return divergentCount === 0
    ? {
        state: "confere",
        label: `${identified.label}: ${records.length} cobrança(s) na taxa contratada`,
        expectedMinor,
        divergentCount
      }
    : {
        state: "diverge",
        label: `${identified.label}: ${divergentCount} de ${records.length} cobrança(s) fora da taxa contratada`,
        expectedMinor,
        divergentCount
      };
}

export function groupAggregates(
  records: AggregateRecord[],
  schedules: BankFeeSchedule[] = []
): AggregateGroup[] {
  const groups = new Map<string, { group: AggregateGroup; records: AggregateRecord[] }>();
  for (const record of records) {
    const nature = classifyMovementNature(record.description);
    if (!AGGREGATE_NATURES.has(nature)) continue;
    const pattern = aggregatePattern(record.description);
    const bankLabel = record.bankName?.trim() || record.accountId?.trim() || "Banco não identificado";
    const key = [nature, pattern, record.direction, bankLabel].join("|");
    const current = groups.get(key);
    if (current) {
      current.records.push(record);
      current.group.recordIds.push(record.id);
      current.group.count += 1;
      current.group.total += Math.abs(Number(record.amount ?? 0));
      if (record.date < current.group.minDate) current.group.minDate = record.date;
      if (record.date > current.group.maxDate) current.group.maxDate = record.date;
    } else {
      groups.set(key, {
        records: [record],
        group: {
          key,
          nature,
          pattern,
          direction: record.direction,
          bankLabel,
          recordIds: [record.id],
          count: 1,
          total: Math.abs(Number(record.amount ?? 0)),
          minDate: record.date,
          maxDate: record.date,
          decidableHere: nature !== "transferencia_interna",
          feeConference: null,
          nextEvidence: NEXT_EVIDENCE[nature] ?? "Evidência da natureza"
        }
      });
    }
  }
  return [...groups.values()]
    .map(({ group, records: groupRecords }) => ({
      ...group,
      feeConference:
        group.nature === "tarifa_bancaria" ? feeConferenceFor(groupRecords, schedules) : null
    }))
    .sort((a, b) => b.count - a.count || b.total - a.total);
}

export function isAcknowledgedAggregate(record: AggregateRecord): boolean {
  return (
    record.status === "ignorado" &&
    (record.category ?? "").startsWith(AGGREGATE_CATEGORY_PREFIX) &&
    AGGREGATE_NATURES.has(classifyMovementNature(record.description))
  );
}
