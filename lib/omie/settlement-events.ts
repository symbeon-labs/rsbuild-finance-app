/**
 * L2 — Baixas como evento (Plano de Extração Omie v2 §3.1).
 *
 * Estado provado contra a Omie real (QA, 2026-12-28/29):
 * - Fonte: ListarMovimentos (financas/mf), item aninhado detalhes/resumo.
 * - detalhes.nCodTitulo, cNatureza, nJuros, nMulta, nDesconto: provados.
 * - Data da baixa: dDtPagamento (nome visto em movementDateFields na
 *   auditoria do sync de histórico QA 2026-12-29; dDtPagto/dDtBaixa não
 *   existem na resposta).
 * - resumo.nValPago é acumulado do título e repete por movimento (vale o
 *   maior, nunca a soma); resumo.nValAberto é o saldo. Nenhum dos dois é
 *   o valor do evento.
 * - detalhes.nValorMovCC não veio (ou veio zerado) na resposta real:
 *   NÃO há campo provado de total/principal por baixa. Total e principal
 *   do evento nascem null honesto até o probe de campos provar a fonte.
 * - ID do movimento, conta da baixa, forma de pagamento e observação da
 *   baixa: sem campo provado. A chave é composta determinística
 *   provisória (multiset) e conta/forma/observação nascem null.
 *
 * Este módulo é puro: parser, chave, classificação e cobertura. A
 * ligação no sync de histórico entra depois do PR #465 (lote 3), que
 * toca title-sync.ts e a rota sync-titles; a persistência depende da
 * migration 20270115000000_omie_settlement_events (preparada, não
 * aplicada sem autorização nomeada de JX).
 */

export type SettlementSide = "payable" | "receivable";

export interface OmieSettlementEvent {
  side: SettlementSide;
  /** codigo_lancamento_omie do título (detalhes.nCodTitulo). */
  omieTitleId: number;
  /** Chave do título no registro local: omie:<lado>:<id>. */
  titleDedupKey: string;
  /** Data da baixa (dDtPagamento), ISO yyyy-mm-dd. Null sem fonte. */
  settlementDate: string | null;
  interestMinor: number;
  fineMinor: number;
  discountMinor: number;
  /** Total do evento: sem campo provado na fonte — null, nunca derivado. */
  totalMinor: number | null;
  /** Principal do evento: sem campo provado na fonte — null. */
  principalMinor: number | null;
  /** resumo.nValPago: acumulado do título na leitura, contexto do evento. */
  accumulatedPaidMinor: number | null;
  /** resumo.nValAberto: saldo do título na leitura. */
  openBalanceMinor: number | null;
  /** Conta da baixa: sem campo provado no movimento — null. */
  accountCode: number | null;
  /** Forma de pagamento: lacuna declarada — null. */
  paymentMethod: string | null;
  /** Observação da baixa: sem campo provado no movimento — null. */
  observation: string | null;
  /** Nomes dos campos-fonte usados (proveniência, sem valores crus). */
  sourceFields: string[];
}

function num(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function minor(value: unknown): number {
  return Math.round(Math.abs(num(value)) * 100);
}

function part(record: Record<string, unknown>, key: string): Record<string, unknown> {
  const value = record[key];
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function omieDateToIso(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const [, dd, mm, yyyy] = match;
  const day = Number(dd);
  const month = Number(mm);
  if (day < 1 || day > 31 || month < 1 || month > 12) return null;
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Um movimento ListarMovimentos vira um evento de baixa, só com campo
 * provado. Movimento de outra natureza ou sem título não vira evento.
 */
export function parseSettlementEvent(
  side: SettlementSide,
  movement: unknown
): OmieSettlementEvent | null {
  if (!movement || typeof movement !== "object") return null;
  const record = movement as Record<string, unknown>;
  const details = part(record, "detalhes");
  const summary = part(record, "resumo");
  const omieTitleId = Math.trunc(num(details.nCodTitulo));
  if (!omieTitleId) return null;
  const nature = typeof details.cNatureza === "string" ? details.cNatureza.toUpperCase() : "";
  const expected = side === "payable" ? "P" : "R";
  if (nature && nature !== expected) return null;

  const sourceFields: string[] = ["detalhes.nCodTitulo"];
  const component = (key: string): number => {
    if (details[key] != null) sourceFields.push(`detalhes.${key}`);
    return minor(details[key]);
  };

  // dDtPagamento é o nome provado; procura nas partes do objeto aninhado
  // sem eleger outra data (vencimento/previsão/emissão não são baixa).
  let settlementDate: string | null = null;
  for (const [partName, partValue] of [
    ["detalhes", details],
    ["resumo", summary],
    ["cabecalho", part(record, "cabecalho")],
    ["", record],
  ] as const) {
    const iso = omieDateToIso(partValue.dDtPagamento);
    if (iso) {
      settlementDate = iso;
      sourceFields.push(partName ? `${partName}.dDtPagamento` : "dDtPagamento");
      break;
    }
  }

  const accumulatedPaidMinor = summary.nValPago != null ? minor(summary.nValPago) : null;
  if (accumulatedPaidMinor != null) sourceFields.push("resumo.nValPago");
  const openBalanceMinor = summary.nValAberto != null ? minor(summary.nValAberto) : null;
  if (openBalanceMinor != null) sourceFields.push("resumo.nValAberto");

  return {
    side,
    omieTitleId,
    titleDedupKey: `omie:${side}:${omieTitleId}`,
    settlementDate,
    interestMinor: component("nJuros"),
    fineMinor: component("nMulta"),
    discountMinor: component("nDesconto"),
    totalMinor: null,
    principalMinor: null,
    accumulatedPaidMinor,
    openBalanceMinor,
    accountCode: null,
    paymentMethod: null,
    observation: null,
    sourceFields,
  };
}

/**
 * Chave composta provisória do evento (sem ID provado na fonte).
 * Multiset: eventos idênticos no mesmo recorte ganham ordinal estável,
 * então re-sincronizar a mesma janela reproduz as mesmas chaves e o
 * upsert por (organization_id, event_key) gera 0 novos. Quando o probe
 * provar um ID de movimento, a chave passa a usá-lo e esta vira legado.
 */
export function settlementEventKey(event: OmieSettlementEvent, ordinal = 1): string {
  const base = [
    "omie-baixa",
    event.side,
    event.omieTitleId,
    event.settlementDate ?? "sem-data",
    event.interestMinor,
    event.fineMinor,
    event.discountMinor,
    event.accumulatedPaidMinor ?? "sem-acumulado",
  ].join(":");
  return ordinal > 1 ? `${base}#${ordinal}` : base;
}

export function assignSettlementEventKeys(
  events: OmieSettlementEvent[]
): Array<OmieSettlementEvent & { eventKey: string }> {
  const seen = new Map<string, number>();
  return events.map((event) => {
    const base = settlementEventKey(event);
    const ordinal = (seen.get(base) ?? 0) + 1;
    seen.set(base, ordinal);
    return { ...event, eventKey: settlementEventKey(event, ordinal) };
  });
}

export type TitleSettlementClass =
  | "sem_evento"
  | "fecha"
  | "desconto_integral"
  | "divergente";

/**
 * Classificação da composição no título liquidado. Desconto integral
 * (QA 2026-12-29: 28 títulos, desconto = principal, caixa 0) é tipo
 * próprio: nunca recebimento/pagamento do principal. Divergência é só
 * o resíduo inexplicado; total que já inclui juros não soma de novo.
 */
export function classifyTitleSettlement(input: {
  amountMinor: number;
  paidMinor: number;
  interestMinor: number | null;
  fineMinor: number | null;
  discountMinor: number | null;
  hasEvent: boolean;
}): TitleSettlementClass {
  if (!input.hasEvent || input.interestMinor == null) return "sem_evento";
  const composition =
    input.amountMinor + input.interestMinor + (input.fineMinor ?? 0) - (input.discountMinor ?? 0);
  if (composition === 0 && (input.discountMinor ?? 0) >= input.amountMinor) {
    return "desconto_integral";
  }
  return input.paidMinor === composition ? "fecha" : "divergente";
}

export interface SettlementEventCoverage {
  settledTitles: number;
  titlesWithEvent: number;
  titlesWithoutEvent: number;
  events: number;
  eventsWithDate: number;
  titlesWithInterest: number;
  compositionCloses: number;
  fullDiscount: number;
  compositionDivergent: number;
}

export function settlementEventCoverage(
  titles: Array<{
    omieTitleId: number;
    amountMinor: number;
    paidMinor: number;
    interestMinor: number | null;
    fineMinor: number | null;
    discountMinor: number | null;
  }>,
  events: OmieSettlementEvent[]
): SettlementEventCoverage {
  const titlesWithEvent = new Set(events.map((event) => event.omieTitleId));
  const coverage: SettlementEventCoverage = {
    settledTitles: titles.length,
    titlesWithEvent: 0,
    titlesWithoutEvent: 0,
    events: events.length,
    eventsWithDate: events.filter((event) => event.settlementDate).length,
    titlesWithInterest: events.filter((event) => event.interestMinor > 0).length
      ? new Set(events.filter((e) => e.interestMinor > 0).map((e) => e.omieTitleId)).size
      : 0,
    compositionCloses: 0,
    fullDiscount: 0,
    compositionDivergent: 0,
  };
  for (const title of titles) {
    const hasEvent = titlesWithEvent.has(title.omieTitleId);
    if (hasEvent) coverage.titlesWithEvent += 1;
    else coverage.titlesWithoutEvent += 1;
    const cls = classifyTitleSettlement({ ...title, hasEvent });
    if (cls === "fecha") coverage.compositionCloses += 1;
    else if (cls === "desconto_integral") coverage.fullDiscount += 1;
    else if (cls === "divergente") coverage.compositionDivergent += 1;
  }
  return coverage;
}

/**
 * Janela incremental por data da baixa com overlap: relê alguns dias
 * antes do watermark; a chave composta torna o overlap idempotente.
 */
export function settlementWindowWithOverlap(
  watermarkIso: string,
  untilIso: string,
  overlapDays = 7
): { de: string; ate: string } {
  const toOmie = (iso: string) => {
    const [yyyy, mm, dd] = iso.split("-");
    return `${dd}/${mm}/${yyyy}`;
  };
  const start = new Date(`${watermarkIso}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - Math.max(0, overlapDays));
  return { de: toOmie(start.toISOString().slice(0, 10)), ate: toOmie(untilIso) };
}

export interface MovementShapeProbe {
  movements: number;
  titles: number;
  movementsPerTitle: Record<string, number>;
  /** Nomes + tipos das chaves por parte. Nunca valores. */
  keysByPart: Record<string, Record<string, string>>;
  /** Candidatos a id/conta/forma/observação/valor presentes, por parte. */
  candidates: Record<string, string[]>;
}

const CANDIDATE_KEY = /cod.*(mov|baixa|cc|conta)|id.*(mov|baixa|conta)|forma|meio|obs|valor|vlr|val|total/i;

/**
 * Probe de forma da resposta real: só nomes e tipos de chave, contagens
 * e presença de candidatos. É assim que ID/conta/forma/total deixam de
 * ser chute sem expor valor de cliente em log ou auditoria.
 */
export function probeMovementShape(movements: unknown[]): MovementShapeProbe {
  const keysByPart: Record<string, Record<string, string>> = {};
  const candidates: Record<string, string[]> = {};
  const perTitle = new Map<number, number>();
  let count = 0;
  for (const movement of movements) {
    if (!movement || typeof movement !== "object") continue;
    count += 1;
    const record = movement as Record<string, unknown>;
    const details = part(record, "detalhes");
    const titleId = Math.trunc(num(details.nCodTitulo));
    if (titleId) perTitle.set(titleId, (perTitle.get(titleId) ?? 0) + 1);
    for (const partName of ["cabecalho", "detalhes", "resumo", ""] as const) {
      const value = partName ? part(record, partName) : record;
      const label = partName || "topo";
      keysByPart[label] ??= {};
      candidates[label] ??= [];
      for (const [key, fieldValue] of Object.entries(value)) {
        if (fieldValue && typeof fieldValue === "object") continue;
        keysByPart[label][key] = Array.isArray(fieldValue) ? "array" : typeof fieldValue;
        if (CANDIDATE_KEY.test(key) && !candidates[label].includes(key)) {
          candidates[label].push(key);
        }
      }
    }
  }
  const movementsPerTitle: Record<string, number> = {};
  for (const n of perTitle.values()) {
    const bucket = n >= 4 ? "4+" : String(n);
    movementsPerTitle[bucket] = (movementsPerTitle[bucket] ?? 0) + 1;
  }
  return { movements: count, titles: perTitle.size, movementsPerTitle, keysByPart, candidates };
}
