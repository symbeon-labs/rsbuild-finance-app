import { expectedFeeMinor, identifyBankFee, type BankFeeSchedule } from "./bank-fees";
import {
  bindAdministratorToOmieAccount,
  identifyCardAdministrator,
  type AdministratorAccountLike,
  type AdministratorBinding,
  type CardAdministrator
} from "./card-administrator";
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
  /** Extratos onde o grupo apareceu (conta de destino, não a administradora). */
  statementBankLabels: string[];
  /**
   * Administradora amarrada pelo movimento (resumo/tarifa), quando houver.
   * O grupo de administradora agrupa pela administradora, não pelo extrato:
   * resumo SafraPay caindo no Safra ou no Itaú é a mesma trilha.
   */
  administrator: CardAdministrator | null;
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
    const administrator = identifyCardAdministrator(record.description);
    const key = administrator
      ? [nature, pattern, record.direction, `administradora:${administrator.id}`].join("|")
      : [nature, pattern, record.direction, bankLabel].join("|");
    const current = groups.get(key);
    if (current) {
      current.records.push(record);
      current.group.recordIds.push(record.id);
      current.group.count += 1;
      if (!current.group.statementBankLabels.includes(bankLabel)) {
        current.group.statementBankLabels.push(bankLabel);
      }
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
          statementBankLabels: [bankLabel],
          administrator,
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

export type AdministratorTrail = {
  administrator: Omit<CardAdministrator, "via">;
  /** Resumo de vendas: o crédito agregado da administradora no extrato. */
  summaryCount: number;
  summaryTotal: number;
  /** Tarifa da operação (ex.: PIX QR SafraPay), conferida à parte. */
  feeCount: number;
  feeTotal: number;
  statementBankLabels: string[];
  minDate: string;
  maxDate: string;
  /** Vínculo com a conta Omie AC; null quando as contas não foram informadas. */
  binding: AdministratorBinding | null;
  feeConference: FeeConference | null;
  /**
   * Estado da conferência — nunca "conciliado": resumo só confere contra a
   * liquidação da administradora e tarifa só contra taxa contratada.
   */
  conferenceState: "aguardando_liquidacao" | "aguardando_taxa_contratada" | "diverge";
  conferenceLabel: string;
  nextEvidence: string;
};

/**
 * Trilha de conferência por administradora: junta resumo de vendas e tarifa
 * da mesma administradora (todas as bandeiras, todos os extratos de destino)
 * numa linha só. Não baixa título, não liquida cartão e não inventa conta
 * corrente — o par é a conta administradora (AC) do Omie, quando cadastrada.
 */
export function administratorTrail(
  records: AggregateRecord[],
  schedules: BankFeeSchedule[] = [],
  omieAccounts?: AdministratorAccountLike[]
): AdministratorTrail[] {
  const byAdmin = new Map<
    string,
    { trail: AdministratorTrail; feeRecords: AggregateRecord[] }
  >();
  for (const record of records) {
    const administrator = identifyCardAdministrator(record.description);
    if (!administrator) continue;
    const bankLabel =
      record.bankName?.trim() || record.accountId?.trim() || "Banco não identificado";
    let entry = byAdmin.get(administrator.id);
    if (!entry) {
      entry = {
        feeRecords: [],
        trail: {
          administrator: {
            id: administrator.id,
            name: administrator.name,
            institutionCode: administrator.institutionCode
          },
          summaryCount: 0,
          summaryTotal: 0,
          feeCount: 0,
          feeTotal: 0,
          statementBankLabels: [],
          minDate: record.date,
          maxDate: record.date,
          binding: omieAccounts
            ? bindAdministratorToOmieAccount(administrator, omieAccounts)
            : null,
          feeConference: null,
          conferenceState: "aguardando_liquidacao",
          conferenceLabel: "",
          nextEvidence: "Liquidação/resumo de vendas da administradora"
        }
      };
      byAdmin.set(administrator.id, entry);
    }
    const { trail } = entry;
    if (!trail.statementBankLabels.includes(bankLabel)) {
      trail.statementBankLabels.push(bankLabel);
    }
    if (record.date < trail.minDate) trail.minDate = record.date;
    if (record.date > trail.maxDate) trail.maxDate = record.date;
    if (administrator.via === "resumo_vendas") {
      trail.summaryCount += 1;
      trail.summaryTotal += Math.abs(Number(record.amount ?? 0));
    } else {
      trail.feeCount += 1;
      trail.feeTotal += Math.abs(Number(record.amount ?? 0));
      entry.feeRecords.push(record);
    }
  }
  return [...byAdmin.values()]
    .map(({ trail, feeRecords }) => {
      const feeConference = feeRecords.length ? feeConferenceFor(feeRecords, schedules) : null;
      const name = trail.administrator.name;
      let conferenceState: AdministratorTrail["conferenceState"];
      let conferenceLabel: string;
      if (feeConference?.state === "diverge") {
        conferenceState = "diverge";
        conferenceLabel = `${name}: tarifa fora da taxa contratada — ${feeConference.label}`;
      } else if (trail.summaryCount > 0) {
        conferenceState = "aguardando_liquidacao";
        conferenceLabel =
          `${name}: ${trail.summaryCount} resumo(s) de vendas aguardando liquidação da administradora` +
          (feeConference && feeConference.state !== "confere"
            ? `; tarifa ainda não conferida (${feeConference.label})`
            : "");
      } else {
        conferenceState = "aguardando_taxa_contratada";
        conferenceLabel = `${name}: só tarifa no período — ${feeConference?.label ?? "sem tabela"}`;
      }
      return { ...trail, feeConference, conferenceState, conferenceLabel };
    })
    .sort((a, b) => b.summaryTotal + b.feeTotal - (a.summaryTotal + a.feeTotal));
}
