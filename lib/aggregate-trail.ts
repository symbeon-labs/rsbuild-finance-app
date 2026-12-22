import {
  expectedFeeMinor,
  identifyBankFee,
  isContractedSchedule,
  type BankFeeSchedule
} from "./bank-fees";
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
 * - tarifa: percentual contratado na governança (bank_fee_schedules
 *   source=contract) confere contra os créditos base do extrato;
 *   observed/sem percentual não confere, divergência só é sinalizada;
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
  | { state: "percentual_sem_base"; label: string; contractedPercent: number }
  | {
      state: "confere" | "diverge";
      label: string;
      /** Fixa: esperado por cobrança. Percentual: esperado total do grupo. */
      expectedMinor: number;
      divergentCount: number;
      contractedPercent?: number;
      chargedMinor?: number;
      /** cobrado - esperado, em centavos (percentual). */
      differenceMinor?: number;
      baseCount?: number;
      baseTotalMinor?: number;
    };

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
  tarifa_bancaria: "Percentual contratado na governança (Taxas bancárias)",
  resumo_cartao: "Liquidação da adquirente (SafraPay/Rede)",
  lote_pagamento: "Títulos que compõem o lote",
  rendimento: "Extrato da aplicação",
  transferencia_interna: "Par saída/entrada na aba de transferências"
};

const minorOf = (record: AggregateRecord) => Math.round(Math.abs(Number(record.amount ?? 0)) * 100);
const brl = (minor: number) =>
  (minor / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const percentLabel = (percent: number) =>
  `${percent.toLocaleString("pt-BR", { maximumFractionDigits: 4 })}%`;

/**
 * Base da tarifa percentual PIX QR SafraPay: créditos "PIX RECEBIDO
 * SAFRAPAY" da mesma conta (ou banco, sem conta) e dentro do período das
 * cobranças do grupo. Sem crédito base no extrato carregado não há
 * conferência — nunca estimar base a partir da própria tarifa.
 */
function pixQrBaseRecords(
  feeRecords: AggregateRecord[],
  allRecords: AggregateRecord[]
): AggregateRecord[] {
  const dates = feeRecords.map((record) => record.date).sort();
  const minDate = dates[0];
  const maxDate = dates[dates.length - 1];
  const accountIds = new Set(feeRecords.map((r) => r.accountId?.trim()).filter(Boolean));
  const bankNames = new Set(feeRecords.map((r) => r.bankName?.trim()).filter(Boolean));
  return allRecords.filter((record) => {
    if (!/^PIX RECEBIDO SAFRAPAY/i.test((record.description ?? "").trim())) return false;
    if (Number(record.amount ?? 0) <= 0) return false;
    if (record.date < minDate || record.date > maxDate) return false;
    if (accountIds.size && record.accountId?.trim()) return accountIds.has(record.accountId.trim());
    if (bankNames.size && record.bankName?.trim()) return bankNames.has(record.bankName.trim());
    return true;
  });
}

export function feeConferenceFor(
  records: AggregateRecord[],
  schedules: BankFeeSchedule[],
  allRecords: AggregateRecord[] = records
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
      label: `${identified.label}: sem percentual contratado — conferência desligada (informe na governança)`
    };
  }
  if (!isContractedSchedule(schedule)) {
    return {
      state: "observada",
      label: `${identified.label}: taxa só observada, sem percentual contratado — não confere`
    };
  }
  if (schedule.feeKind === "percent" || schedule.feeKind === "percent_with_cap") {
    const contractedPercent = schedule.feePercent ?? 0;
    const bases =
      identified.operation === "pix_qr_code" ? pixQrBaseRecords(records, allRecords) : [];
    if (!bases.length) {
      return {
        state: "percentual_sem_base",
        label: `${identified.label}: contratado ${percentLabel(contractedPercent)}, sem crédito PIX RECEBIDO SAFRAPAY da mesma conta/período no extrato — não confere`,
        contractedPercent
      };
    }
    const baseTotalMinor = bases.reduce((acc, record) => acc + minorOf(record), 0);
    const expectedMinor = bases.reduce(
      (acc, record) => acc + (expectedFeeMinor(schedule, minorOf(record)) ?? 0),
      0
    );
    const chargedMinor = records.reduce((acc, record) => acc + minorOf(record), 0);
    const differenceMinor = chargedMinor - expectedMinor;
    // Arredondamento por cobrança: tolera 1 centavo por tarifa do grupo.
    const withinTolerance = Math.abs(differenceMinor) <= Math.max(1, records.length);
    const detail =
      `contratado ${percentLabel(contractedPercent)} sobre ${bases.length} crédito(s) ` +
      `PIX RECEBIDO SAFRAPAY (${brl(baseTotalMinor)}): esperado ${brl(expectedMinor)}, ` +
      `cobrado ${brl(chargedMinor)} em ${records.length} tarifa(s)`;
    return withinTolerance
      ? {
          state: "confere",
          label: `${identified.label}: confere — ${detail}`,
          expectedMinor,
          divergentCount: 0,
          contractedPercent,
          chargedMinor,
          differenceMinor,
          baseCount: bases.length,
          baseTotalMinor
        }
      : {
          state: "diverge",
          label:
            `${identified.label}: DIVERGE ${differenceMinor > 0 ? "+" : "−"}${brl(Math.abs(differenceMinor))} — ${detail}. ` +
            `Confira período/conta da base antes de contestar.`,
          expectedMinor,
          divergentCount: records.length,
          contractedPercent,
          chargedMinor,
          differenceMinor,
          baseCount: bases.length,
          baseTotalMinor
        };
  }
  const expectedMinor = expectedFeeMinor(schedule, 0) ?? 0;
  const divergentCount = records.filter((record) => minorOf(record) !== expectedMinor).length;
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
  schedules: BankFeeSchedule[] = [],
  /** Extrato completo p/ base da tarifa percentual (crédito pode já estar conciliado). */
  allRecords: AggregateRecord[] = records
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
        group.nature === "tarifa_bancaria"
          ? feeConferenceFor(groupRecords, schedules, allRecords)
          : null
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
