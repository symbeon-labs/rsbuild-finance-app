import { suggestOmieCandidates, type OmieCandidate } from "./reconciliation-suggestions";
import { titleComparisonAmount } from "./match-memory";
import { compositionLabel, explainInterest } from "./settlement-composition";
import type { FinancialRecord, OmieRecord } from "./finance";
import type { ReceivableTitle, ReconciliationMatch } from "./reconciliation";
import {
  accountCompatibility, approxToleranceLimit, counterpartySignal, countReady,
  isEligibleForTitleMatch, isExactAmount, isPendingMovement,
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

/** Resolve config por organização com fallback seguro para qualquer entrada. */
export function resolveTenantReconciliationConfig(input?: unknown): TenantReconciliationConfig {
  const d = DEFAULT_TENANT_RECONCILIATION_CONFIG;
  if (!input || typeof input !== "object") return { ...d, ignoredIdentityTokens: [...d.ignoredIdentityTokens] };
  const raw = input as Record<string, unknown>;
  // Régua única (lote 4): janela, tolerância, limite e tokens de
  // contraparte são os da fachada em TODA superfície. A config local do
  // navegador (até 60 dias) divergia da Rubi/servidor, que não leem
  // localStorage — personalização da régua volta quando morar no
  // servidor (lote 5), valendo para todos ao mesmo tempo. Só
  // includeSettledTitles segue personalizável: é recorte de exibição do
  // histórico, não definição de exato/pronto.
  return {
    windowDays: d.windowDays,
    approxTolerancePercent: d.approxTolerancePercent,
    approxToleranceFloor: d.approxToleranceFloor,
    includeSettledTitles: typeof raw.includeSettledTitles === "boolean" ? raw.includeSettledTitles : d.includeSettledTitles,
    candidateLimit: d.candidateLimit,
    ignoredIdentityTokens: [...d.ignoredIdentityTokens],
  };
}

export type TitleCandidate = {
  title: ReceivableTitle;
  confidence: "exato" | "aproximado" | string;
  amountDifference: number;
  notes: string[];
  evidence: string[];
};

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
  // Entrada única (lote 4): pendente + elegível. Agregado nunca vira
  // candidato título a título e movimento já conciliado/ignorado não
  // entra — em nenhum caminho, inclusive atalho de matches e chamada
  // direta. Mesa e Central podem passar universos diferentes; a
  // disposição nasce do mesmo recorte.
  pendingRecords = pendingRecords.filter(
    (r) => isPendingMovement(r) && isEligibleForTitleMatch(r.description)
  );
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
  // Identidade preparada uma vez por título; o sinal em si é o da fachada.
  const prepared = eligible.map((title) => ({
    title,
    identity: {
      documentNumber: title.documentNumber,
      ourNumber: title.ourNumber,
      // Fantasia e razão social são sinais alternativos (fachada).
      names: [title.customerName, title.customerLegalName],
      // CPF/CNPJ é a identidade forte do extrato (PIX/boleto trazem o
      // documento); razão × fantasia diverge demais p/ ser a única via.
      counterpartyDoc: title.customerDoc,
    },
    // Título liquidado confere contra a data da baixa, não do vencimento:
    // prazo de 30-60 dias jogava o movimento para fora da janela.
    dueMs: Date.parse(`${title.status === "baixado" && title.settlementDate ? title.settlementDate : title.dueDate}T00:00:00Z`),
    settledByDate: title.status === "baixado" && Boolean(title.settlementDate),
    titleAmount: titleComparisonAmount(title),
  }));

  for (const bankRecord of pendingRecords) {
    const exacts = matchesByBankId.get(bankRecord.id)?.filter((m) => m.title.status !== "cancelado");
    if (exacts?.length) {
      // Atalho não fura a régua: exato só com valor exato contra o saldo
      // comparável e conta não divergente; senão é revisão nomeada.
      map.set(bankRecord.id, exacts.map((m) => {
        const exactAmount = isExactAmount(bankRecord.amount, titleComparisonAmount(m.title));
        const accountDivergent = accountCompatibility(m.title.bankAccount, bankRecord) === "divergente";
        const confidence = m.confidence === "exato" && exactAmount && !accountDivergent
          ? "exato" : "aproximado";
        const notes = accountDivergent
          ? [...m.notes, `Conta divergente: título prevê ${m.title.bankAccount}, movimento em outra conta — revisar.`]
          : m.notes;
        return {
          title: m.title, confidence,
          amountDifference: exactAmount ? 0 : m.amountDifference,
          notes, evidence: notes,
        };
      }));
      continue;
    }
    // amount é sempre positivo (Math.abs na ingestão) — quem manda é direction.
    // Sem isto, toda saída virava crédito e casava com título a receber (P0 28/12).
    const isBankCredit = bankRecord.direction === "entrada";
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
      const signal = counterpartySignal(bankRecord.description, prep.identity);
      if (!signal) continue;
      const evidenceKind = signal === "documento_contraparte" ? "CPF/CNPJ"
        : signal === "documento" ? "Documento"
        : signal === "nosso_numero" ? "Nosso número" : "Contraparte";
      const identificationNote = signal === "documento"
        ? `Identificado pelo nº do documento ${title.documentNumber}`
        : signal === "nosso_numero"
          ? "Identificado pelo Nosso Número do boleto"
          : signal === "documento_contraparte"
            ? "Identificado pelo CPF/CNPJ da contraparte"
            : null;
      const dateEvidence = prep.settledByDate
        ? `Baixa até ${config.windowDays} dias`
        : `Vencimento até ${config.windowDays} dias`;
      const explanation = explainInterest({
        bankAmount: bankAbs,
        principal: title.status === "baixado" ? title.amount : prep.titleAmount,
        settled: title.status === "baixado",
        dueDate: title.dueDate, recordDate: bankRecord.date,
        interest: title.interest, fine: title.fine, discount: title.discount,
      });
      const accountDivergent = accountCompatibility(title.bankAccount, bankRecord) === "divergente";
      if (isExactAmount(bankAbs, prep.titleAmount) && !accountDivergent) {
        candidates.push({ title, confidence: "exato", amountDifference: 0,
          notes: [...(identificationNote ? [identificationNote] : []), explanation.kind === "omie"
            ? `Exato com juros · conferir: ${compositionLabel({ principal: title.amount, interest: explanation.interest, fine: explanation.fine, discount: explanation.discount, source: "omie" })}`
            : "Valor idêntico ao saldo do título"],
          evidence: [evidenceKind, "Direção compatível", dateEvidence,
            explanation.kind === "omie" ? "Exato com juros (Omie)" : "Valor exato"] });
      } else if (isExactAmount(bankAbs, prep.titleAmount) && accountDivergent) {
        // Valor exato em conta errada não é pronto: revisão nomeada.
        candidates.push({ title, confidence: "aproximado", amountDifference: 0,
          notes: [...(identificationNote ? [identificationNote] : []), `Conta divergente: título prevê ${title.bankAccount}, movimento em outra conta — revisar.`],
          evidence: [evidenceKind, "Conta divergente", dateEvidence, "Valor exato"] });
      } else {
        candidates.push({ title, confidence: "aproximado", amountDifference: bankAbs - prep.titleAmount,
          notes: [...(identificationNote ? [identificationNote] : []), explanation.kind === "presumed"
            ? `Juros presumido (título aberto pago atrasado): ${compositionLabel({ principal: prep.titleAmount, interest: explanation.interest, source: "presumed" })}`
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
  // Reserva única título↔movimento na disposição (lote 4): o mesmo
  // título exato para dois movimentos é pronto para UM; o outro vira
  // revisão nomeada já no candidato — card, chip/filtro, lista e lote
  // leem a mesma disposição sem dedup paralelo em cada tela.
  const reservedTitleIds = new Set<string>();
  for (const record of pendingRecords) {
    const candidates = map.get(record.id);
    if (!candidates || candidates.length !== 1 || candidates[0].confidence !== "exato") continue;
    const titleId = candidates[0].title.id;
    if (!reservedTitleIds.has(titleId)) { reservedTitleIds.add(titleId); continue; }
    const note = "Título já está pronto por outro movimento — possível duplicado, revisar.";
    map.set(record.id, [{
      ...candidates[0], confidence: "aproximado",
      notes: [...candidates[0].notes, note],
      evidence: [...candidates[0].evidence, "Título duplicado"],
    }]);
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
  // Mesma entrada da fachada: pendente + elegível (agregado na trilha
  // própria, conciliado/ignorado fora) — Central e mesa convergem aqui
  // mesmo passando universos diferentes.
  pendingRecords = pendingRecords.filter(
    (record) => isPendingMovement(record) && isEligibleForTitleMatch(record.description)
  );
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
