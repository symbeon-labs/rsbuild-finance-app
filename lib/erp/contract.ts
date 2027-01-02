/**
 * Contrato de adaptador ERP do RSBUILD OS — registrado no motor.
 *
 * O núcleo (conciliação, lote, auditoria, Torre, Precificação) fala somente
 * o modelo canônico deste arquivo. Cada ERP entra por um adaptador que
 * declara, contra uma versão deste contrato, o que sabe ler, o que devolve
 * e quais lacunas nomeia. Lacuna declarada nunca vira número inventado.
 *
 * Regras que o contrato impõe a todo adaptador:
 * - ERP é somente leitura pela plataforma; retorno é arquivo/modelo do ERP
 *   preenchido para o operador conferir e importar.
 * - Títulos vivem em registro local permanente, sincronizado
 *   incrementalmente; tela lê o registro, API só no sync governado.
 * - Erro do ERP é sanitizado por camada (código/detalhe, sem segredo).
 * - Baixa nasce só de confirmação humana sobre título aberto; conferência
 *   de título já liquidado nunca gera nova baixa nem linha de retorno.
 * - Retorno tem anti-reemissão: linha exportada não reexporta; estorno
 *   não reemite retorno antigo.
 * - Personalização é declarada por workspace (contas, bancos, categorias,
 *   tabelas, limiares), nunca constante escondida no núcleo.
 * - Nenhum dado, decisão ou segredo cruza workspace/empresa.
 */

export const ERP_ADAPTER_CONTRACT_VERSION = "1.0.0" as const;

/** Capacidades que um adaptador pode declarar. */
export type ErpCapability =
  | "titles.open.read"
  | "titles.settled.read"
  | "titles.legal_name.read"
  | "settlements.breakdown.read"
  | "settlements.events.read"
  | "counterparties.read"
  | "accounts.read"
  | "accounts.balance.read"
  | "categories.read"
  | "products.read"
  | "products.cost.read"
  | "products.last_purchase.read"
  | "price_tables.read"
  | "return.spreadsheet.generate"
  | "change.webhook"
  | "change.date_filter";

/** Lacuna nomeada: capacidade ausente/parcial com motivo honesto. */
export type ErpCapabilityGap = {
  capability: ErpCapability;
  state: "absent" | "partial" | "unproven";
  reason: string;
};

export type ErpSyncRules = {
  /** Plataforma nunca escreve no ERP. */
  readOnly: true;
  /** Registro local permanente; tela não chama a API do ERP. */
  localRegistry: true;
  /** Sync incremental por marca d'água quando a fonte permite. */
  incremental: boolean;
  /** Fila única por workspace, cooldown e backoff governados. */
  governedConsumption: true;
  /** Erro sanitizado por camada, sem segredo nem dado sensível. */
  sanitizedLayerErrors: true;
};

export type ErpReturnRules = {
  /** Quem importa no ERP: o operador, nunca a plataforma. */
  importedBy: "operator";
  /** Só baixa executada em título aberto ainda não exportada entra. */
  onlyExecutedOpenSettlements: true;
  /** Conferência de título já liquidado nunca vira linha de retorno. */
  conferencesExcluded: true;
  /** Linha exportada não reexporta; estorno não reemite retorno antigo. */
  antiReemission: true;
  /** Modelo oficial do ERP versionado por workspace/lado. */
  versionedTemplatePerWorkspace: true;
};

/** Personalização declarada por workspace, fora do núcleo. */
export type ErpWorkspacePersonalization = {
  mappedBankAccounts: readonly string[];
  watchedPriceTables: readonly string[];
  marginTargetByFamily: Readonly<Record<string, number>>;
  alertThresholds: Readonly<Record<string, number>>;
};

export type ErpAdapterDeclaration = {
  /** Identidade estável do adaptador, ex. "omie". */
  adapterId: string;
  displayName: string;
  /** Versão do contrato que este adaptador implementa. */
  contractVersion: string;
  /** Valor gravado em source_system nos registros vindos deste ERP. */
  sourceSystem: string;
  capabilities: readonly ErpCapability[];
  gaps: readonly ErpCapabilityGap[];
  sync: ErpSyncRules;
  returnRules: ErpReturnRules;
};

/* ---------------- Modelo canônico (sem nome de ERP) ---------------- */

export type CanonicalTitleSide = "payable" | "receivable";

export type CanonicalCounterparty = {
  displayName: string;
  legalName: string | null;
  document: string | null;
};

export type CanonicalTitle = {
  side: CanonicalTitleSide;
  /** Identidade estável no ERP de origem, única por workspace/lado. */
  sourceReference: string;
  documentNumber: string | null;
  counterparty: CanonicalCounterparty;
  category: string | null;
  dueDate: string;
  amountMinor: number;
  balanceMinor: number;
  status: "open" | "partial" | "settled" | "cancelled";
  installment: string | null;
};

export type CanonicalSettlementBreakdown = {
  principalMinor: number;
  interestMinor: number;
  fineMinor: number;
  discountMinor: number;
  settledDate: string | null;
};

export type CanonicalProduct = {
  sourceReference: string;
  code: string;
  name: string;
  family: string | null;
  costMinor: number | null;
  lastPurchaseMinor: number | null;
};

export type CanonicalAccount = {
  sourceReference: string;
  name: string;
  balanceMinor: number | null;
};

/* ---------------- Conformidade ---------------- */

export type ErpConformanceIssue = { code: string; detail: string };

const KNOWN_CAPABILITIES: ReadonlySet<string> = new Set<ErpCapability>([
  "titles.open.read",
  "titles.settled.read",
  "titles.legal_name.read",
  "settlements.breakdown.read",
  "settlements.events.read",
  "counterparties.read",
  "accounts.read",
  "accounts.balance.read",
  "categories.read",
  "products.read",
  "products.cost.read",
  "products.last_purchase.read",
  "price_tables.read",
  "return.spreadsheet.generate",
  "change.webhook",
  "change.date_filter",
]);

/**
 * Valida a declaração de um adaptador contra o contrato vigente.
 * Adaptador de versão antiga falha aqui antes de produção, nunca em silêncio.
 */
export function checkErpAdapterDeclaration(
  declaration: ErpAdapterDeclaration
): ErpConformanceIssue[] {
  const issues: ErpConformanceIssue[] = [];
  if (declaration.contractVersion !== ERP_ADAPTER_CONTRACT_VERSION) {
    issues.push({
      code: "contract_version_mismatch",
      detail: `${declaration.adapterId} declara contrato ${declaration.contractVersion}; vigente é ${ERP_ADAPTER_CONTRACT_VERSION}.`,
    });
  }
  if (!declaration.adapterId.trim() || !declaration.sourceSystem.trim()) {
    issues.push({
      code: "adapter_identity_missing",
      detail: "Adaptador precisa de adapterId e sourceSystem estáveis.",
    });
  }
  const declared = new Set<string>();
  for (const capability of declaration.capabilities) {
    if (!KNOWN_CAPABILITIES.has(capability)) {
      issues.push({
        code: "capability_unknown",
        detail: `Capacidade fora do contrato: ${capability}.`,
      });
    }
    if (declared.has(capability)) {
      issues.push({
        code: "capability_duplicated",
        detail: `Capacidade declarada duas vezes: ${capability}.`,
      });
    }
    declared.add(capability);
  }
  for (const gap of declaration.gaps) {
    if (!gap.reason.trim()) {
      issues.push({
        code: "gap_without_reason",
        detail: `Lacuna ${gap.capability} sem motivo nomeado.`,
      });
    }
    if (gap.state === "absent" && declared.has(gap.capability)) {
      issues.push({
        code: "gap_contradicts_capability",
        detail: `${gap.capability} declarada como capacidade e como lacuna ausente.`,
      });
    }
  }
  if (!declared.has("titles.open.read")) {
    issues.push({
      code: "titles_open_required",
      detail: "Sem leitura de títulos abertos não há conciliação nem auditoria.",
    });
  }
  return issues;
}

/** Título canônico válido: identidade, valor e saldo coerentes. */
export function checkCanonicalTitle(title: CanonicalTitle): ErpConformanceIssue[] {
  const issues: ErpConformanceIssue[] = [];
  if (!title.sourceReference.trim()) {
    issues.push({ code: "title_identity_missing", detail: "Título sem identidade de origem." });
  }
  if (!Number.isInteger(title.amountMinor) || !Number.isInteger(title.balanceMinor)) {
    issues.push({ code: "title_amount_not_minor", detail: "Valores canônicos são inteiros em centavos." });
  }
  if (title.balanceMinor < 0 || title.balanceMinor > Math.abs(title.amountMinor)) {
    issues.push({ code: "title_balance_out_of_range", detail: "Saldo fora do intervalo do título." });
  }
  if (title.status === "settled" && title.balanceMinor !== 0) {
    issues.push({
      code: "settled_title_with_balance",
      detail: "Título liquidado com saldo seria conferência virando baixa nova.",
    });
  }
  if (!title.counterparty.displayName.trim()) {
    issues.push({ code: "counterparty_missing", detail: "Contraparte sem nome de exibição." });
  }
  return issues;
}

/**
 * Elegibilidade de retorno no nível do contrato: só baixa executada em
 * título aberto, ainda não exportada, entra. Conferência nunca entra.
 */
export function isReturnEligible(input: {
  decisionKind: "settlement" | "conference";
  titleWasOpen: boolean;
  executed: boolean;
  alreadyExported: boolean;
}): boolean {
  return (
    input.decisionKind === "settlement" &&
    input.titleWasOpen &&
    input.executed &&
    !input.alreadyExported
  );
}
