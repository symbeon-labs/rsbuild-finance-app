import {
  AGGREGATE_NATURES,
  classifyMovementNature,
  type MovementNature,
} from "./movement-nature";

/**
 * Fachada única da régua de conciliação (auditoria 2026-12-22).
 *
 * Antes havia quatro motores com definições próprias de exato/janela/
 * tolerância e só a mesa filtrava movimento agregado — um resumo SafraPay
 * ou tarifa podia virar "pronto para baixar" via matchTitlesWithRecords,
 * suggestBankTitleMatches ou pelo motor bidirecional da Rubi.
 *
 * A régua da mesa está CONGELADA e é a referência: janela de 14 dias,
 * aproximado até 5% (piso R$ 5), exato = mesmo centavo, agregado nunca
 * casa título a título. Mesa, Central e Rubi consomem esta definição;
 * nenhum motor redefine esses números localmente.
 *
 * Lote 4 (auditoria 2026-12-28, régua única/contadores): esta fachada é
 * a disposição única — predicado de pendente, sinal de contraparte,
 * conta como trava quando real e reserva título↔movimento moram aqui;
 * card, chip/filtro, lista, lote, Central, Rubi, Baixas e Torre leem a
 * mesma disposição, sem contador paralelo.
 */

export const RECONCILIATION_RULE = {
  /** Janela movimento × vencimento (ou data da baixa, se liquidado). */
  windowDays: 14,
  /** Tolerância percentual do candidato aproximado (mesa). */
  approxTolerancePercent: 5,
  /** Piso em R$ da tolerância do aproximado (mesa). */
  approxToleranceFloor: 5,
  /** Máximo de candidatos exibidos por movimento. */
  candidateLimit: 3,
  /** Sufixos societários ignorados ao casar contraparte. */
  ignoredIdentityTokens: [
    "ltda", "eireli", "alimentos", "comercio", "atacado", "varejo", "distribuidora",
  ],
  /**
   * Sub-janela do agrupado (vários movimentos somando um título): exige
   * proximidade maior que a janela geral para não somar ruído distante.
   */
  groupedWindowDays: 7,
} as const;

/** Naturezas agregadas: trilha própria, nunca sugestão/pronto título a título. */
export { AGGREGATE_NATURES, classifyMovementNature };
export type { MovementNature };

export function isAggregateMovement(description: string): boolean {
  return AGGREGATE_NATURES.has(classifyMovementNature(description ?? ""));
}

/** Elegível para casamento título a título / lançamento a lançamento. */
export function isEligibleForTitleMatch(description: string): boolean {
  return !isAggregateMovement(description);
}

/** Exato = mesmo centavo (sinal ignorado). Sem tolerância escondida. */
export function isExactAmount(a: number, b: number): boolean {
  return (
    Number.isFinite(a) &&
    Number.isFinite(b) &&
    Math.round(Math.abs(a) * 100) === Math.round(Math.abs(b) * 100)
  );
}

/** Limite R$ do candidato aproximado para um valor de título. */
export function approxToleranceLimit(
  titleAmount: number,
  config: { approxTolerancePercent: number; approxToleranceFloor: number } = RECONCILIATION_RULE
): number {
  return Math.max(
    config.approxToleranceFloor,
    (Math.abs(titleAmount) * config.approxTolerancePercent) / 100
  );
}

/** Dentro da janela congelada (dias absolutos, datas YYYY-MM-DD). */
export function withinWindow(
  movementDate: string,
  referenceDate: string,
  windowDays: number = RECONCILIATION_RULE.windowDays
): boolean {
  const days =
    Math.abs(Date.parse(`${movementDate}T00:00:00Z`) - Date.parse(`${referenceDate}T00:00:00Z`)) /
    86_400_000;
  return Number.isFinite(days) && days <= windowDays;
}

/**
 * Predicado único de movimento pendente (lote 4 auditoria 2026-12-28):
 * mesa, Central, Rubi, Baixas e Torre entram pela MESMA porta. Antes a
 * mesa incluía `conciliado` sem decisão e a Central só `pendente` — os
 * prontos divergiam por entrada, não por régua. Decisão ativa sincroniza
 * o status (RPC), então pendente é o estado honesto de "ainda decide".
 * Sem status informado (fixture/legado) não inventa pendência nem a nega:
 * quem chama com registro real sempre traz status.
 */
export function isPendingMovement(record: { status?: string | null }): boolean {
  return record.status === undefined || record.status === null || record.status === "pendente";
}

/** Normalização única de identidade (contraparte/documento/conta). */
export function normalizeIdentityText(value: string): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export type CounterpartyIdentity = {
  documentNumber?: string | null;
  ourNumber?: string | null;
  /** Nome fantasia e razão social: sinais alternativos, vale o melhor. */
  names?: ReadonlyArray<string | null | undefined>;
  /** CPF/CNPJ da contraparte. */
  counterpartyDoc?: string | null;
};

export type CounterpartySignal = "documento_contraparte" | "documento" | "nosso_numero" | "contraparte";

/**
 * Sinal único de contraparte (lote 4): a mesma evidência que a mesa exige
 * para candidato — CPF/CNPJ, documento, nosso número ou tokens do nome
 * (≥2 tokens ou 1 token ≥8, sufixos societários ignorados). Nenhum motor
 * (mesa/Central/Rubi/Baixas/Torre/servidor) redefine esse limiar.
 */
export function counterpartySignal(
  description: string,
  identity: CounterpartyIdentity
): CounterpartySignal | null {
  const text = normalizeIdentityText(description ?? "");
  const compact = text.replace(/\s+/g, "");
  const tokens = new Set(text.split(/\s+/).filter(Boolean));
  const digits = (description ?? "").replace(/\D/g, "");
  const docDigits = (identity.counterpartyDoc ?? "").replace(/\D/g, "");
  if (docDigits.length >= 11 && digits.includes(docDigits)) return "documento_contraparte";
  const document = normalizeIdentityText(identity.documentNumber ?? "").replace(/\s+/g, "");
  if (document.length >= 4 && compact.includes(document)) return "documento";
  const ourNumber = normalizeIdentityText(identity.ourNumber ?? "").replace(/\s+/g, "");
  if (ourNumber.length >= 4 && compact.includes(ourNumber)) return "nosso_numero";
  const ignored = new Set<string>(RECONCILIATION_RULE.ignoredIdentityTokens);
  for (const name of identity.names ?? []) {
    const nameTokens = normalizeIdentityText(name ?? "").split(/\s+/)
      .filter((token) => token.length >= 4 && !ignored.has(token));
    const matched = nameTokens.filter((token) => tokens.has(token));
    if (matched.length >= 2 || matched.some((token) => token.length >= 8)) return "contraparte";
  }
  return null;
}

export type AccountCompatibility = "compativel" | "divergente" | "desconhecida";

/** Bancos identificáveis por palavra-chave no texto da conta. */
const BANK_KEYWORDS: Record<string, string> = {
  itau: "itau", unibanco: "itau", bradesco: "bradesco", santander: "santander",
  safra: "safra", safrapay: "safra", caixa: "caixa", cef: "caixa",
  brasil: "brasil", bb: "brasil", nordeste: "nordeste", bnb: "nordeste",
  inter: "inter", nubank: "nubank", nu: "nubank", sicoob: "sicoob",
  sicredi: "sicredi", banrisul: "banrisul", c6: "c6", xp: "xp", btg: "btg",
  stone: "stone", pagbank: "pagbank", pagseguro: "pagbank", mercadopago: "mercadopago",
  cresol: "cresol", unicred: "unicred", daycoval: "daycoval", pine: "pine",
  original: "original", modal: "modal", pan: "pan", bmg: "bmg", volkswagen: "volkswagen",
};

function bankKeywordsOf(text: string): Set<string> {
  const found = new Set<string>();
  for (const token of normalizeIdentityText(text).split(/\s+/)) {
    const bank = BANK_KEYWORDS[token];
    if (bank) found.add(bank);
  }
  return found;
}

/** Código de banco no fim do texto do título ("descricao · 341") ou isolado. */
function bankCodeOf(text: string): number | null {
  const tail = normalizeIdentityText(text).split(/\s+/).pop() ?? "";
  if (!/^\d{1,3}$/.test(tail)) return null;
  const code = Number(tail);
  return code > 0 ? code : null;
}

/**
 * Conta como critério/trava quando é real dos dois lados (lote 4): título
 * prevê conta no Omie (texto `descricao · codigo_banco`) e o movimento
 * traz banco do extrato. Banco identificado e diferente = divergente —
 * nunca pronto, vai para revisão nomeada. Um dos lados sem identificação
 * (conta genérica, sem código/nome) = desconhecida, não trava nem finge.
 */
export function accountCompatibility(
  titleBankAccount: string | null | undefined,
  record: { bankCode?: string | null; bankName?: string | null; accountLabel?: string | null }
): AccountCompatibility {
  const titleText = (titleBankAccount ?? "").trim();
  if (!titleText) return "desconhecida";
  const recordCodeRaw = (record.bankCode ?? "").replace(/\D/g, "");
  const recordCode = recordCodeRaw ? Number(recordCodeRaw) : null;
  const titleCode = bankCodeOf(titleText);
  if (titleCode !== null && recordCode !== null && recordCode > 0) {
    return titleCode === recordCode ? "compativel" : "divergente";
  }
  const titleBanks = bankKeywordsOf(titleText);
  const recordBanks = bankKeywordsOf(`${record.bankName ?? ""} ${record.accountLabel ?? ""}`);
  if (!titleBanks.size || !recordBanks.size) return "desconhecida";
  return [...titleBanks].some((bank) => recordBanks.has(bank)) ? "compativel" : "divergente";
}

export type ReadyKind = "conferir" | "baixar" | null;

/**
 * Único candidato exato: título já liquidado no Omie é CONFERIR (decisão
 * sem nova baixa); título em aberto/parcial é BAIXAR. Nunca misturar os
 * dois num contador só — era a origem do "pronto" inflado na Central.
 */
export function readyKind(
  candidates: ReadonlyArray<{ confidence: string; title: { status?: string } }> | undefined
): ReadyKind {
  if (!candidates || candidates.length !== 1 || candidates[0].confidence !== "exato") return null;
  if (candidates[0].title.status === "baixado") return "conferir";
  if (candidates[0].title.status === "cancelado") return null;
  return "baixar";
}

export type ReadyCounters = {
  /** Exatos únicos no total (conferir + baixar) — compatibilidade. */
  readyCount: number;
  readyAmount: number;
  /** Exato contra título já liquidado: confirmar conferência, sem baixa. */
  conferenceCount: number;
  conferenceAmount: number;
  /** Exato contra título em aberto: pronto para baixar. */
  settleCount: number;
  settleAmount: number;
};

/**
 * Fonte única dos contadores ready — mesa, Central, Torre e Baixas leem
 * daqui. Mesma disposição do lote/lista (lote 4): pendente, agregado
 * fora, conta divergente fora e título reservado uma única vez — dois
 * movimentos exatos para o mesmo título contam UM pronto (era o card
 * 394 × lista 392). O segundo movimento é revisão, não pronto.
 */
export function countReady(
  records: ReadonlyArray<{
    id: string; amount: number; description: string; status?: string | null;
    bankCode?: string | null; bankName?: string | null; accountLabel?: string | null;
  }>,
  candidatesByBankId: Map<
    string,
    ReadonlyArray<{ confidence: string; title: { id?: string; status?: string; bankAccount?: string | null } }>
  >
): ReadyCounters {
  const counters: ReadyCounters = {
    readyCount: 0, readyAmount: 0,
    conferenceCount: 0, conferenceAmount: 0,
    settleCount: 0, settleAmount: 0,
  };
  const reservedTitleIds = new Set<string>();
  for (const record of records) {
    if (!isPendingMovement(record)) continue;
    if (isAggregateMovement(record.description)) continue;
    const candidates = candidatesByBankId.get(record.id);
    const kind = readyKind(candidates);
    if (!kind || !candidates?.length) continue;
    const title = candidates[0].title;
    if (accountCompatibility(title.bankAccount, record) === "divergente") continue;
    if (title.id) {
      if (reservedTitleIds.has(title.id)) continue;
      reservedTitleIds.add(title.id);
    }
    const amount = Math.abs(record.amount);
    counters.readyCount += 1;
    counters.readyAmount += amount;
    if (kind === "conferir") {
      counters.conferenceCount += 1;
      counters.conferenceAmount += amount;
    } else {
      counters.settleCount += 1;
      counters.settleAmount += amount;
    }
  }
  return counters;
}

/**
 * Memória da baixa: a rota confirm recebe justification (memória do motor)
 * e observation (rótulo da UI); o RPC persiste uma observação só. Antes a
 * rota ignorava a justification e a memória se perdia na baixa. Memória
 * vem primeiro, nunca é cortada pelo rótulo.
 */
export function resolveAllocationObservation(body: {
  justification?: unknown;
  observation?: unknown;
}): string | null {
  const justification = typeof body.justification === "string" ? body.justification.trim() : "";
  const observation = typeof body.observation === "string" ? body.observation.trim() : "";
  const merged = [justification, observation].filter(Boolean).join(" · ");
  return merged ? merged.slice(0, 1000) : null;
}
