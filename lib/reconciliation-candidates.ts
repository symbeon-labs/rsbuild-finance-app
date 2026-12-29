import { suggestOmieCandidates, type OmieCandidate } from "./reconciliation-suggestions";
import { titleComparisonAmount } from "./match-memory";
import { compositionLabel, explainInterest } from "./settlement-composition";
import type { FinancialRecord, OmieRecord } from "./finance";
import type { ReceivableTitle, ReconciliationMatch } from "./reconciliation";
import {
  approxToleranceLimit, countReady, isEligibleForTitleMatch, isExactAmount,
  RECONCILIATION_RULE, type ReadyCounters,
} from "./reconciliation-rule";

/**
 * Motor único de sugestões da conciliação.
 *
 * Central e mesa Conciliar consomem ESTE módulo — nenhuma tela recalcula
 * candidato por conta própria, então sugestões/prontos não divergem.
 *
 * Personalização por empresa: parâmetros por organização com defaults
 * seguros. Config inválida (tipo errado, fora da faixa, NaN) cai no
 * default — personalizar nunca quebra o fluxo, só ajusta a régua.
 */
export type TenantReconciliationConfig = {
  /** Janela em dias entre movimento e vencimento do título. */
  windowDays: number;
  /** Tolerância percentual para candidato aproximado. */
  approxTolerancePercent: number;
  /** Tolerância mínima em R$ para candidato aproximado. */
  approxToleranceFloor: number;
  /** Títulos baixados do histórico conferem extrato passado. */
  includeSettledTitles: boolean;
  /** Máximo de candidatos Omie por movimento. */
  candidateLimit: number;
  /** Tokens ignorados ao casar contraparte (sufixos societários etc.). */
  ignoredIdentityTokens: string[];
};

/** Defaults = régua congelada da mesa (reconciliation-rule). */
export const DEFAULT_TENANT_RECONCILIATION_CONFIG: TenantReconciliationConfig = {
  windowDays: RECONCILIATION_RULE.windowDays,
  approxTolerancePercent: RECONCILIATION_RULE.approxTolerancePercent,
  approxToleranceFloor: RECONCILIATION_RULE.approxToleranceFloor,
  includeSettledTitles: true,
  candidateLimit: RECONCILIATION_RULE.candidateLimit,
  ignoredIdentityTokens: [...RECONCILIATION_RULE.ignoredIdentityTokens],
};

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

/** Resolve config por organização com fallback seguro para qualquer entrada. */
export function resolveTenantReconciliationConfig(input?: unknown): TenantReconciliationConfig {
  const d = DEFAULT_TENANT_RECONCILIATION_CONFIG;
  if (!input || typeof input !== "object") return { ...d, ignoredIdentityTokens: [...d.ignoredIdentityTokens] };
  const raw = input as Record<string, unknown>;
  const tokens = Array.isArray(raw.ignoredIdentityTokens)
    ? raw.ignoredIdentityTokens.filter((t): t is string => typeof t === "string" && t.trim().length > 0).map((t) => t.trim().toLowerCase())
    : [...d.ignoredIdentityTokens];
  return {
    windowDays: Math.round(clampNumber(raw.windowDays, d.windowDays, 0, 60)),
    approxTolerancePercent: clampNumber(raw.approxTolerancePercent, d.approxTolerancePercent, 0, 20),
    approxToleranceFloor: clampNumber(raw.approxToleranceFloor, d.approxToleranceFloor, 0, 1000),
    includeSettledTitles: typeof raw.includeSettledTitles === "boolean" ? raw.includeSettledTitles : d.includeSettledTitles,
    candidateLimit: Math.round(clampNumber(raw.candidateLimit, d.candidateLimit, 1, 10)),
    ignoredIdentityTokens: tokens,
  };
}

export type TitleCandidate = {
  title: ReceivableTitle;
  confidence: "exato" | "aproximado" | string;
  amountDifference: number;
  notes: string[];
  evidence: string[];
};

const normalizeIdentity = (value: string) =>
  value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("pt-BR").replace(/[^a-z0-9]+/g, " ").trim();

/** Candidatos de título Omie por movimento pendente — a régua da mesa. */
export function buildTitleCandidates(
  pendingRecords: FinancialRecord[],
  titles: ReceivableTitle[],
  matches: ReconciliationMatch[] = [],
  configInput?: unknown
): Map<string, TitleCandidate[]> {
  const config = resolveTenantReconciliationConfig(configInput);
  const map = new Map<string, TitleCandidate[]>();
  if (!titles.length) return map;
  // P0: agregado nunca vira candidato título a título — em nenhum caminho,
  // inclusive o atalho de matches pré-calculados e chamada direta a esta função.
  pendingRecords = pendingRecords.filter((r) => isEligibleForTitleMatch(r.description));
  const eligible = titles.filter(
    (t) => t.status !== "cancelado" && (config.includeSettledTitles || t.status !== "baixado")
  );
  const matchesByBankId = new Map<string, ReconciliationMatch[]>();
  for (const m of matches) {
    if (!m.statementRecord?.id) continue;
    const list = matchesByBankId.get(m.statementRecord.id) ?? [];
    list.push(m);
    matchesByBankId.set(m.statementRecord.id, list);
  }
  const ignored = new Set(config.ignoredIdentityTokens);
  // Pré-cálculo: normalizar 6k títulos uma vez, não 4k×6k vezes.
  const prepared = eligible.map((title) => ({
    title,
    document: normalizeIdentity(title.documentNumber).replace(/\s+/g, ""),
    ourNumber: normalizeIdentity(title.ourNumber ?? "").replace(/\s+/g, ""),
    // Fantasia e razão social são sinais alternativos: vale o melhor dos
    // dois conjuntos, sem somar token de um nome com token do outro.
    identityTokenSets: [title.customerName, title.customerLegalName ?? ""]
      .map((name) => normalizeIdentity(name).split(/\s+/)
        .filter((token) => token.length >= 4 && !ignored.has(token)))
      .filter((tokens) => tokens.length > 0),
    // CPF/CNPJ é a identidade forte do extrato (PIX/boleto trazem o documento);
    // razão social × nome fantasia diverge demais para ser a única via.
    counterpartyDocDigits: (title.customerDoc ?? "").replace(/\D/g, ""),
    // Título liquidado confere contra a data da baixa, não do vencimento:
    // prazo de 30-60 dias jogava o movimento para fora da janela.
    dueMs: Date.parse(`${title.status === "baixado" && title.settlementDate ? title.settlementDate : title.dueDate}T00:00:00Z`),
    settledByDate: title.status === "baixado" && Boolean(title.settlementDate),
    titleAmount: titleComparisonAmount(title),
  }));

  for (const bankRecord of pendingRecords) {
    const exacts = matchesByBankId.get(bankRecord.id)?.filter((m) => m.title.status !== "cancelado");
    if (exacts?.length) {
      map.set(bankRecord.id, exacts.map((m) => ({
        title: m.title, confidence: m.confidence, amountDifference: m.amountDifference,
        notes: m.notes, evidence: m.notes,
      })));
      continue;
    }
    // amount é sempre positivo (Math.abs na ingestão) — quem manda é direction.
    // Sem isto, toda saída virava crédito e casava com título a receber (P0 28/12).
    const isBankCredit = bankRecord.direction === "entrada";
    const description = normalizeIdentity(bankRecord.description);
    const descriptionCompact = description.replace(/\s+/g, "");
    const descriptionTokens = new Set(description.split(/\s+/));
    const descriptionDigits = bankRecord.description.replace(/\D/g, "");
    const movementDate = Date.parse(`${bankRecord.date}T00:00:00Z`);
    const bankAbs = Math.abs(bankRecord.amount);
    const candidates: TitleCandidate[] = [];

    for (const prep of prepared) {
      const { title } = prep;
      if (isBankCredit === (title.category === "payable")) continue;
      // Cortes baratos primeiro: data e valor eliminam quase tudo.
      const days = Math.abs(movementDate - prep.dueMs) / 86_400_000;
      if (!Number.isFinite(days) || days > config.windowDays) continue;
      const diff = Math.abs(bankAbs - prep.titleAmount);
      const approxLimit = approxToleranceLimit(prep.titleAmount, config);
      if (diff >= 0.01 && diff > approxLimit) continue;
      const documentMatch = prep.document.length >= 4 && descriptionCompact.includes(prep.document);
      const ourNumberMatch = prep.ourNumber.length >= 4 && descriptionCompact.includes(prep.ourNumber);
      const matchedTokens = prep.identityTokenSets
        .map((tokens) => tokens.filter((token) => descriptionTokens.has(token)))
        .sort((a, b) => b.length - a.length)[0] ?? [];
      const counterpartyMatch = matchedTokens.length >= 2 || matchedTokens.some((token) => token.length >= 8);
      const docMatch = prep.counterpartyDocDigits.length >= 11 && descriptionDigits.includes(prep.counterpartyDocDigits);
      if (!documentMatch && !ourNumberMatch && !counterpartyMatch && !docMatch) continue;
      const evidenceKind = docMatch ? "CPF/CNPJ" : documentMatch ? "Documento" : ourNumberMatch ? "Nosso número" : "Contraparte";
      const dateEvidence = prep.settledByDate
        ? `Baixa até ${config.windowDays} dias`
        : `Vencimento até ${config.windowDays} dias`;
      const explanation = explainInterest({
        bankAmount: bankAbs, principal: title.amount,
        settled: title.status === "baixado",
        interest: title.interest, fine: title.fine, discount: title.discount,
      });
      if (isExactAmount(bankAbs, prep.titleAmount)) {
        candidates.push({ title, confidence: "exato", amountDifference: 0,
          notes: [explanation.kind === "omie"
            ? `Exato com juros · conferir: ${compositionLabel({ principal: title.amount, interest: explanation.interest, fine: explanation.fine, discount: explanation.discount, source: "omie" })}`
            : "Valor idêntico ao saldo do título"],
          evidence: [evidenceKind, "Direção compatível", dateEvidence,
            explanation.kind === "omie" ? "Exato com juros (Omie)" : "Valor exato"] });
      } else {
        candidates.push({ title, confidence: "aproximado", amountDifference: bankAbs - prep.titleAmount,
          notes: [explanation.kind === "presumed"
            ? `Juros presumido (título aberto pago atrasado): ${compositionLabel({ principal: title.amount, interest: explanation.interest, source: "presumed" })}`
            : `Diferença de valor: ${(bankAbs - prep.titleAmount).toFixed(2)}`],
          evidence: [evidenceKind, "Direção compatível", dateEvidence,
            explanation.kind === "presumed" ? "Juros presumido — confirmar" : "Valor aproximado"] });
      }
    }
    if (!candidates.length) continue;
    candidates.sort((a, b) =>
      a.confidence === b.confidence
        ? Math.abs(a.amountDifference) - Math.abs(b.amountDifference)
        : a.confidence === "exato" ? -1 : 1);
    const best = candidates[0];
    const tied = candidates.filter((c) => c.confidence === best.confidence
      && Math.abs(c.amountDifference) === Math.abs(best.amountDifference));
    map.set(bankRecord.id, tied.length === 1 ? [best] : tied.slice(0, config.candidateLimit));
  }
  return map;
}

export type SuggestionSummary = ReadyCounters & {
  titleCandidatesByBankId: Map<string, TitleCandidate[]>;
  suggestionsByBankId: Map<string, OmieCandidate[]>;
  /** Movimentos com alguma sugestão (título ou lançamento Omie). */
  suggestedCount: number;
  /** Elegíveis sem sugestão: mesma régua de atenção da mesa, Central e Torre. */
  attentionCount: number;
  // readyCount/readyAmount = conferir + baixar; use conference*/settle*
  // para exibir — liquidado exato não é "pronto para baixar".
};

/** Resumo único consumido por Central e mesa. */
export function suggestionSummary(
  pendingRecords: FinancialRecord[],
  titles: ReceivableTitle[],
  omieRecords: OmieRecord[] = [],
  matches: ReconciliationMatch[] = [],
  configInput?: unknown
): SuggestionSummary {
  const config = resolveTenantReconciliationConfig(configInput);
  // Agregado (tarifa/cartão/lote/transferência/rendimento) não casa título
  // a título: fora das sugestões e dos prontos, na trilha própria.
  pendingRecords = pendingRecords.filter((record) => isEligibleForTitleMatch(record.description));
  const titleCandidatesByBankId = buildTitleCandidates(pendingRecords, titles, matches, config);
  const suggestionsByBankId = new Map<string, OmieCandidate[]>();
  for (const record of pendingRecords) {
    const candidates = suggestOmieCandidates(record, omieRecords, { limit: config.candidateLimit });
    if (candidates.length) suggestionsByBankId.set(record.id, candidates);
  }
  const suggested = new Set([...titleCandidatesByBankId.keys(), ...suggestionsByBankId.keys()]);
  return {
    titleCandidatesByBankId, suggestionsByBankId, suggestedCount: suggested.size,
    attentionCount: Math.max(0, pendingRecords.length - suggested.size),
    ...countReady(pendingRecords, titleCandidatesByBankId),
  };
}

/** Config personalizada da organização (JSON), sempre com fallback seguro. */
export function tenantConfigFromJson(json: string | null | undefined): TenantReconciliationConfig {
  if (!json) return resolveTenantReconciliationConfig(undefined);
  try { return resolveTenantReconciliationConfig(JSON.parse(json)); }
  catch { return resolveTenantReconciliationConfig(undefined); }
}
export function tenantConfigStorageKey(organizationId: string) {
  return `rsbuild_reconciliation_config_${organizationId}`;
}
