/**
 * Juros por mês — painel sóbrio na mesa de Conciliação (QA e operacional,
 * mesmo desenho; JX 2026-12-29 tirou Central/Torre do QA e o indicador
 * não nasce na Torre). Agregação pura sobre os títulos já carregados do registro
 * local (/api/titles): zero chamada nova ao Omie, sem migration.
 *
 * Regras:
 * - Mês = mês do pagamento (settlementDate), caixa realizado; nunca o
 *   vencimento, que contaria presumido como fato.
 * - Recebidos (cliente pagou atrasado) e pagos (pagamos atrasado) sempre
 *   separados, nunca líquidos em silêncio.
 * - Só juros real: título liquidado (baixado) com settlement_interest > 0.
 *   Presumido de título aberto fica fora do total — é decisão pendente na
 *   mesa, não indicador.
 * - Quebra desconhecida (interest undefined, pré-sync) fica fora da soma e
 *   entra na cobertura "quebra conhecida em X de Y liquidados". Nulo não
 *   vira zero: interest === 0 é quebra conhecida sem juros.
 */

export type MonthlyInterestSide = "received" | "paid";

export interface MonthlyInterestTitle {
  category?: string;
  status: string;
  amount: number;
  dueDate: string;
  settlementDate?: string;
  interest?: number;
  fine?: number;
  discount?: number;
}

export interface MonthlyInterestMonth {
  /** "2026-11" — mês do pagamento. */
  month: string;
  interest: number;
  fine: number;
  discount: number;
  /** Principal dos títulos com juros no mês (denominador do %). */
  principal: number;
  titleCount: number;
  /** Juros / principal dos títulos com juros, em %. Null sem principal. */
  interestPct: number | null;
  /** Atraso médio em dias (pagamento − vencimento). Null sem datas válidas. */
  avgLateDays: number | null;
}

export interface MonthlyInterestCoverage {
  /** Liquidados com quebra conhecida (interest definido, inclusive 0). */
  known: number;
  /** Total de liquidados do lado. */
  settled: number;
  /** Títulos com juros real conhecido mas sem data de baixa: fora da série
   * mensal, nunca em silêncio (QA 2026-12-29: 82 títulos, painel vazio). */
  interestWithoutDate: number;
  /** Soma dos juros conhecidos sem data de baixa. */
  interestWithoutDateTotal: number;
}

export interface MonthlyInterestSummary {
  received: MonthlyInterestMonth[];
  paid: MonthlyInterestMonth[];
  coverage: {
    received: MonthlyInterestCoverage;
    paid: MonthlyInterestCoverage;
  };
}

const MONTH_KEY = /^(\d{4})-(0[1-9]|1[0-2])-(\d{2})/;

function monthKeyOf(date: string | undefined): string | null {
  if (!date) return null;
  const match = MONTH_KEY.exec(date);
  if (!match) return null;
  const day = Number(match[3]);
  if (day < 1 || day > 31) return null;
  return `${match[1]}-${match[2]}`;
}

function sideOf(title: MonthlyInterestTitle): MonthlyInterestSide {
  return title.category === "payable" ? "paid" : "received";
}

function lateDays(title: MonthlyInterestTitle): number | null {
  if (!title.settlementDate || !title.dueDate) return null;
  const settled = Date.parse(`${title.settlementDate.slice(0, 10)}T00:00:00Z`);
  const due = Date.parse(`${title.dueDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(settled) || Number.isNaN(due)) return null;
  return Math.round((settled - due) / 86_400_000);
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export function summarizeMonthlyInterest(
  titles: MonthlyInterestTitle[]
): MonthlyInterestSummary {
  const buckets: Record<MonthlyInterestSide, Map<string, MonthlyInterestMonth & { lateDaysSum: number; lateDaysCount: number }>> = {
    received: new Map(),
    paid: new Map()
  };
  const coverage: MonthlyInterestSummary["coverage"] = {
    received: { known: 0, settled: 0, interestWithoutDate: 0, interestWithoutDateTotal: 0 },
    paid: { known: 0, settled: 0, interestWithoutDate: 0, interestWithoutDateTotal: 0 }
  };

  for (const title of titles) {
    if (title.status !== "baixado") continue; // aberto/parcial: presumido fora
    const side = sideOf(title);
    coverage[side].settled += 1;
    if (title.interest === undefined) continue; // quebra desconhecida: fora da soma
    coverage[side].known += 1;
    if (!(title.interest > 0)) continue; // conhecida sem juros: cobertura, não mês
    const month = monthKeyOf(title.settlementDate);
    if (!month) {
      // Juros real sem data de baixa: fora da série, contado e somado na
      // cobertura para o painel nomear — nunca "nenhum juros conhecido".
      coverage[side].interestWithoutDate += 1;
      coverage[side].interestWithoutDateTotal += title.interest;
      continue;
    }

    let bucket = buckets[side].get(month);
    if (!bucket) {
      bucket = {
        month, interest: 0, fine: 0, discount: 0, principal: 0,
        titleCount: 0, interestPct: null, avgLateDays: null,
        lateDaysSum: 0, lateDaysCount: 0
      };
      buckets[side].set(month, bucket);
    }
    bucket.interest += title.interest;
    bucket.fine += title.fine ?? 0;
    bucket.discount += title.discount ?? 0;
    bucket.principal += title.amount;
    bucket.titleCount += 1;
    const days = lateDays(title);
    if (days !== null) {
      bucket.lateDaysSum += days;
      bucket.lateDaysCount += 1;
    }
  }

  const finalize = (side: MonthlyInterestSide): MonthlyInterestMonth[] =>
    [...buckets[side].values()]
      .sort((a, b) => b.month.localeCompare(a.month))
      .map(({ lateDaysSum, lateDaysCount, ...month }) => ({
        ...month,
        interest: round2(month.interest),
        fine: round2(month.fine),
        discount: round2(month.discount),
        principal: round2(month.principal),
        interestPct: month.principal > 0 ? round2((month.interest / month.principal) * 100) : null,
        avgLateDays: lateDaysCount > 0 ? Math.round((lateDaysSum / lateDaysCount) * 10) / 10 : null
      }));

  coverage.received.interestWithoutDateTotal = round2(coverage.received.interestWithoutDateTotal);
  coverage.paid.interestWithoutDateTotal = round2(coverage.paid.interestWithoutDateTotal);
  return { received: finalize("received"), paid: finalize("paid"), coverage };
}

/** Rótulo curto do mês: "2026-11" → "nov/2026". */
export function monthlyInterestLabel(month: string): string {
  const names = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const [year, mm] = month.split("-");
  const name = names[Number(mm) - 1];
  return name ? `${name}/${year}` : month;
}

export interface ConciliacaoInterestIntent {
  interest: true;
  dateFrom: string;
  dateTo: string;
}

/**
 * Intenção do clique no mês: mesa com chip "Com juros"
 * ligado e período daquele mês. Ressalva de recorte (rotulada no painel):
 * a mesa filtra pela data do movimento bancário e inclui presumido; a
 * painel soma mês de liquidação, só juros real — a lista pode diferir
 * levemente do total do painel.
 */
export function interestMonthIntent(month: string): ConciliacaoInterestIntent {
  const [year, mm] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, mm, 0)).getUTCDate();
  return {
    interest: true,
    dateFrom: `${month}-01`,
    dateTo: `${month}-${String(lastDay).padStart(2, "0")}`
  };
}

/**
 * Linha-resumo do painel recolhido: juros do mês corrente, só quando
 * houver valor em algum lado. Null = sem linha de valor (sem zero fingido).
 */
export function currentMonthInterestLine(
  titles: MonthlyInterestTitle[],
  now: Date = new Date()
): { month: string; received: number; paid: number; intent: ConciliacaoInterestIntent } | null {
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const summary = summarizeMonthlyInterest(titles);
  const received = summary.received.find((m) => m.month === month)?.interest ?? 0;
  const paid = summary.paid.find((m) => m.month === month)?.interest ?? 0;
  if (received <= 0 && paid <= 0) return null;
  return { month, received, paid, intent: interestMonthIntent(month) };
}
