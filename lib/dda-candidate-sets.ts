import { titleComparisonAmount } from "./match-memory";
import { RECONCILIATION_RULE, isAggregateMovement } from "./reconciliation-rule";
import type { ReceivableTitle } from "./reconciliation";

/**
 * Conjuntos candidatos N:1 para boleto DDA agregado.
 *
 * "PAGAMENTO DE BOLETO DDA" é um lançamento bancário que agrega vários
 * boletos: não existe um título único para indicar manualmente. O motor
 * monta conjuntos de títulos Omie a pagar (abertos e já liquidados) cuja
 * soma fecha o valor do movimento ao centavo, na janela de vencimento/
 * baixa ao redor da data. Nenhum conjunto é inventado: sem fechamento
 * exato dentro dos tetos, o resultado é vazio e a direção é a trilha de
 * agregado DDA aguardando o detalhamento do banco (arquivo DDA/CNAB).
 *
 * Confirmação: conjunto só de títulos já liquidados confirma como
 * conferência auditada, sem nova baixa (caminho separado). Conjunto com
 * título aberto confirma pela alocação transacional N:1
 * (confirm_dda_set_allocation): aberto baixa pelo saldo, liquidado só
 * confere dentro do conjunto, soma exata ao centavo, uma transação.
 */

export const DDA_SET_LIMITS = {
  /** Janela de vencimento/baixa ao redor da data do movimento. */
  windowDays: RECONCILIATION_RULE.windowDays,
  /** Teto de títulos candidatos avaliados (mais próximos da data). */
  maxPool: 60,
  /** Teto de títulos por conjunto. */
  maxSetSize: 8,
  /** Conjuntos retornados, já ranqueados. */
  maxSets: 3,
  /** Orçamento de nós da busca; estourar marca truncated, nunca inventa. */
  maxNodes: 250_000
} as const;

export type DdaCandidateSet = {
  titles: ReceivableTitle[];
  totalMinor: number;
  differenceMinor: number;
  settledCount: number;
  openCount: number;
  maxDateDistanceDays: number;
  /** Só conjunto integralmente liquidado confirma (conferência, sem baixa). */
  confirmableAsConference: boolean;
  /** Conjunto com título aberto confirma baixando os abertos (N:1). */
  confirmableAsSetAllocation: boolean;
  reason: string;
};

export type DdaCandidateResult = {
  sets: DdaCandidateSet[];
  poolSize: number;
  truncated: boolean;
};

function normalize(description: string): string {
  return (description ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function isDdaAggregateMovement(description: string, direction?: string): boolean {
  // Conjunto DDA é saída (boleto pago); entrada com DDA não ganha rótulo
  // de agregado nem esconde a busca manual (rota/RPC já exigem saída).
  if (direction !== undefined && direction !== "saída") return false;
  // Régua única com o banco: confirm_dda_set_allocation exige descrição
  // agregada (private.is_aggregate_bank_description) E a palavra DDA.
  // Aceitar qualquer "DDA" aqui oferecia conjunto na tela/rota que o RPC
  // recusava com dda_set_requires_dda_movement (achado QA matriz72,
  // 2027-01-01: "PAGAMENTO DDA" passava na rota e caía no banco).
  // Paridade exata com o RPC: agregado (mesma classificação da natureza
  // que espelha is_aggregate_bank_description) E palavra DDA. Nem mais
  // estreito (SISPAG DDA o banco aceita) nem mais largo (PAGAMENTO DDA
  // solto o banco recusa).
  return /\bDDA\b/.test(normalize(description)) && isAggregateMovement(description);
}

function dayDistance(a: string, b: string): number {
  const ms = Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.abs(Math.round(ms / 86_400_000)) : Number.POSITIVE_INFINITY;
}

function titleReferenceDate(title: ReceivableTitle): string {
  return title.status === "baixado" && title.settlementDate ? title.settlementDate : title.dueDate;
}

export function findDdaCandidateSets(
  record: { amount: number; date: string; direction?: string; description?: string },
  titles: ReceivableTitle[],
  limits: Partial<Record<keyof typeof DDA_SET_LIMITS, number>> = {}
): DdaCandidateResult {
  const { windowDays, maxPool, maxSetSize, maxSets, maxNodes } = { ...DDA_SET_LIMITS, ...limits };
  const targetMinor = Math.round(Math.abs(record.amount) * 100);
  if (!targetMinor || (record.direction && record.direction !== "saída")) {
    return { sets: [], poolSize: 0, truncated: false };
  }

  const eligible = titles
    .filter((title) => title.category === "payable" && title.status !== "cancelado")
    .map((title) => ({
      title,
      minor: Math.round(titleComparisonAmount(title) * 100),
      distance: dayDistance(record.date, titleReferenceDate(title))
    }))
    .filter((item) => item.minor > 0 && item.minor <= targetMinor && item.distance <= windowDays)
    .sort((a, b) => a.distance - b.distance || b.minor - a.minor);

  const poolTruncated = eligible.length > maxPool;
  // Busca por valor decrescente poda melhor; o ranking final usa distância.
  const pool = eligible.slice(0, maxPool).sort((a, b) => b.minor - a.minor);
  const suffixSums = new Array<number>(pool.length + 1).fill(0);
  for (let i = pool.length - 1; i >= 0; i--) suffixSums[i] = suffixSums[i + 1] + pool[i].minor;

  const found: DdaCandidateSet[] = [];
  let nodes = 0;
  let truncated = poolTruncated;

  const visit = (index: number, sum: number, picked: typeof pool) => {
    if (found.length >= maxSets * 4) { truncated = true; return; }
    if (++nodes > maxNodes) { truncated = true; return; }
    if (sum === targetMinor && picked.length >= 1) {
      const settledCount = picked.filter((item) => item.title.status === "baixado").length;
      const openCount = picked.length - settledCount;
      const maxDistance = Math.max(...picked.map((item) => item.distance));
      found.push({
        titles: picked.map((item) => item.title),
        totalMinor: sum,
        differenceMinor: 0,
        settledCount,
        openCount,
        maxDateDistanceDays: maxDistance,
        confirmableAsConference: openCount === 0,
        confirmableAsSetAllocation: openCount > 0,
        reason: openCount === 0
          ? `${picked.length} título(s) já liquidado(s) no Omie fecham o valor ao centavo · maior distância de data ${maxDistance} dia(s) · conferência sem nova baixa`
          : `${picked.length} título(s) fecham o valor ao centavo (${settledCount} liquidado(s), ${openCount} aberto(s)) · maior distância de data ${maxDistance} dia(s) · confirmar baixa os abertos e confere os liquidados no conjunto, numa transação`
      });
      return;
    }
    if (index >= pool.length || picked.length >= maxSetSize || sum > targetMinor) return;
    if (sum + suffixSums[index] < targetMinor) return;
    visit(index + 1, sum + pool[index].minor, [...picked, pool[index]]);
    visit(index + 1, sum, picked);
  };
  visit(0, 0, []);

  const sets = found
    .sort((a, b) =>
      Number(b.confirmableAsConference) - Number(a.confirmableAsConference) ||
      a.maxDateDistanceDays - b.maxDateDistanceDays ||
      a.titles.length - b.titles.length
    )
    .slice(0, maxSets);

  return { sets, poolSize: pool.length, truncated };
}
