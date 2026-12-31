/**
 * Aprovação registrada de mudança de preço (Precificação).
 *
 * Regra única, pura e testável — tela, rota e testes leem daqui:
 * - cenários de margem por base de custo (CMC, última compra e a base
 *   conservadora = maior custo conhecido); base ausente = margem null,
 *   nunca inventada;
 * - alçada de aprovação: admin aprova o rotineiro; owner aprova quando
 *   a margem conservadora fica abaixo de 20%, quando a variação passa
 *   de 10% ou quando não há custo conhecido (margem desconhecida);
 * - quem propõe não aprova a própria proposta (segregação);
 * - aprovado ≠ executado: a aprovação registra a decisão e a auditoria;
 *   nada aqui escreve no Omie nem muda o preço do registro local. A
 *   execução (aplicar no Omie) é manual e marcada depois, com registro.
 */

export type PriceProposalStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "cancelled"
  | "executed";

export type ApproverRole = "admin" | "owner";
export type OrgRoleLike = "owner" | "admin" | "operator" | "viewer";

export const MARGIN_FLOOR_PCT = 20;
export const VARIATION_OWNER_THRESHOLD_PCT = 10;

export interface CostBases {
  costCmcMinor: number | null;
  lastPurchaseMinor: number | null;
}

export interface MarginScenario {
  basis: "cmc" | "last_purchase" | "conservative";
  label: string;
  costMinor: number | null;
  /** Margem sobre o preço, em % com 1 casa; null sem base ou sem preço. */
  marginPct: number | null;
  signal: "sem custo" | "abaixo do custo" | "margem baixa" | "ok";
}

function marginPct(priceMinor: number, costMinor: number | null): number | null {
  if (costMinor == null || costMinor <= 0 || priceMinor <= 0) return null;
  return Math.round(((priceMinor - costMinor) / priceMinor) * 1000) / 10;
}

function signalFor(priceMinor: number, costMinor: number | null): MarginScenario["signal"] {
  if (costMinor == null || costMinor <= 0) return "sem custo";
  if (priceMinor <= costMinor) return "abaixo do custo";
  const pct = marginPct(priceMinor, costMinor);
  return pct != null && pct < MARGIN_FLOOR_PCT ? "margem baixa" : "ok";
}

/** Maior custo conhecido; null quando nenhuma base existe. */
export function conservativeCostMinor(costs: CostBases): number | null {
  const known = [costs.costCmcMinor, costs.lastPurchaseMinor].filter(
    (value): value is number => value != null && value > 0
  );
  return known.length ? Math.max(...known) : null;
}

export function marginScenarios(priceMinor: number, costs: CostBases): MarginScenario[] {
  const conservative = conservativeCostMinor(costs);
  const rows: Array<[MarginScenario["basis"], string, number | null]> = [
    ["cmc", "Custo CMC", costs.costCmcMinor],
    ["last_purchase", "Última compra", costs.lastPurchaseMinor],
    ["conservative", "Base conservadora (maior custo)", conservative],
  ];
  return rows.map(([basis, label, costMinor]) => ({
    basis,
    label,
    costMinor: costMinor != null && costMinor > 0 ? costMinor : null,
    marginPct: marginPct(priceMinor, costMinor),
    signal: signalFor(priceMinor, costMinor),
  }));
}

/** Sinal da linha: manda a base conservadora; nomeia a base quando ela não é o CMC. */
export function marginSignalLabel(priceMinor: number, costs: CostBases): string {
  const conservative = conservativeCostMinor(costs);
  if (conservative == null) return "sem custo";
  const signal = signalFor(priceMinor, conservative);
  if (signal === "ok") return "ok";
  const basisIsLastPurchase =
    costs.lastPurchaseMinor != null &&
    costs.lastPurchaseMinor === conservative &&
    costs.lastPurchaseMinor !== costs.costCmcMinor;
  if (signal === "abaixo do custo") {
    return basisIsLastPurchase ? "abaixo da últ. compra" : "abaixo do custo";
  }
  return basisIsLastPurchase ? "margem baixa (últ. compra)" : "margem baixa";
}

export function variationPct(currentMinor: number, proposedMinor: number): number | null {
  if (currentMinor <= 0) return null;
  return Math.round(((proposedMinor - currentMinor) / currentMinor) * 1000) / 10;
}

export interface ApprovalTier {
  requiredRole: ApproverRole;
  reasons: string[];
}

/** Alçada: owner quando margem conservadora < piso, variação grande ou sem custo. */
export function approvalTier(
  currentMinor: number,
  proposedMinor: number,
  costs: CostBases
): ApprovalTier {
  const reasons: string[] = [];
  const conservative = conservativeCostMinor(costs);
  if (conservative == null) {
    reasons.push("sem custo conhecido: margem desconhecida");
  } else {
    const pct = marginPct(proposedMinor, conservative);
    if (pct != null && pct < MARGIN_FLOOR_PCT) {
      reasons.push(
        `margem na base conservadora ${pct.toFixed(1).replace(".", ",")}% abaixo do piso de ${MARGIN_FLOOR_PCT}%`
      );
    }
  }
  const variation = variationPct(currentMinor, proposedMinor);
  if (variation == null) {
    reasons.push("preço atual zero/ausente: variação não calculável");
  } else if (Math.abs(variation) > VARIATION_OWNER_THRESHOLD_PCT) {
    reasons.push(
      `variação de ${variation.toFixed(1).replace(".", ",")}% acima de ${VARIATION_OWNER_THRESHOLD_PCT}%`
    );
  }
  return { requiredRole: reasons.length ? "owner" : "admin", reasons };
}

export function roleMeetsTier(role: OrgRoleLike, requiredRole: ApproverRole): boolean {
  if (requiredRole === "owner") return role === "owner";
  return role === "owner" || role === "admin";
}

export type ProposalAction = "approve" | "reject" | "cancel" | "execute";

export interface ProposalState {
  status: PriceProposalStatus;
  proposedBy: string;
  requiredRole: ApproverRole;
}

/**
 * Quem pode fazer o quê, com o motivo da recusa nomeado.
 * approve/reject: alçada + segregação (proponente não decide a própria).
 * cancel: proponente ou owner, só pendente. execute: admin/owner, só aprovada.
 */
export function proposalActionAllowed(
  action: ProposalAction,
  proposal: ProposalState,
  actor: { userId: string; role: OrgRoleLike }
): { allowed: true } | { allowed: false; reason: string } {
  if (action === "approve" || action === "reject") {
    if (proposal.status !== "pending") {
      return { allowed: false, reason: `proposta não está pendente (está ${proposal.status})` };
    }
    if (actor.userId === proposal.proposedBy) {
      return { allowed: false, reason: "quem propôs não decide a própria proposta" };
    }
    if (!roleMeetsTier(actor.role, proposal.requiredRole)) {
      return {
        allowed: false,
        reason: `alçada desta proposta é ${proposal.requiredRole}; seu papel é ${actor.role}`,
      };
    }
    return { allowed: true };
  }
  if (action === "cancel") {
    if (proposal.status !== "pending") {
      return { allowed: false, reason: `só proposta pendente cancela (está ${proposal.status})` };
    }
    if (actor.userId !== proposal.proposedBy && actor.role !== "owner") {
      return { allowed: false, reason: "só quem propôs (ou owner) cancela a proposta" };
    }
    return { allowed: true };
  }
  // execute
  if (proposal.status !== "approved") {
    return {
      allowed: false,
      reason: `só proposta aprovada marca execução (está ${proposal.status}); aprovado ≠ executado`,
    };
  }
  if (actor.role !== "owner" && actor.role !== "admin") {
    return { allowed: false, reason: "marcar execução exige admin ou owner" };
  }
  return { allowed: true };
}

export function validateProposalInput(input: {
  currentMinor: number;
  proposedMinor: number;
  reason: string;
}): { ok: true } | { ok: false; reason: string } {
  if (!Number.isInteger(input.proposedMinor) || input.proposedMinor <= 0) {
    return { ok: false, reason: "preço proposto precisa ser maior que zero" };
  }
  if (input.proposedMinor === input.currentMinor) {
    return { ok: false, reason: "preço proposto igual ao atual: nada a aprovar" };
  }
  if (!input.reason.trim()) {
    return { ok: false, reason: "motivo da mudança é obrigatório para o registro" };
  }
  return { ok: true };
}

/** Linha do banco → forma da tela/rota, com cenários recalculados da regra única. */
export function serializeProposal(row: Record<string, unknown>) {
  const current = Number(row.current_price_minor);
  const proposed = Number(row.proposed_price_minor);
  const costs: CostBases = {
    costCmcMinor: row.cost_cmc_minor == null ? null : Number(row.cost_cmc_minor),
    lastPurchaseMinor:
      row.last_purchase_minor == null ? null : Number(row.last_purchase_minor),
  };
  return {
    id: String(row.id),
    omieCode: String(row.omie_code),
    description: String(row.description),
    tableCode: row.table_code == null ? null : String(row.table_code),
    tableName: row.table_name == null ? null : String(row.table_name),
    currentPriceMinor: current,
    proposedPriceMinor: proposed,
    variationPct: variationPct(current, proposed),
    ...costs,
    scenarios: marginScenarios(proposed, costs),
    requiredRole: String(row.required_role),
    tierReasons: Array.isArray(row.tier_reasons) ? row.tier_reasons : [],
    reason: String(row.reason),
    status: String(row.status),
    proposedBy: String(row.proposed_by),
    proposedAt: String(row.proposed_at),
    decidedBy: row.decided_by == null ? null : String(row.decided_by),
    decidedAt: row.decided_at == null ? null : String(row.decided_at),
    decisionNote: row.decision_note == null ? null : String(row.decision_note),
    executedBy: row.executed_by == null ? null : String(row.executed_by),
    executedAt: row.executed_at == null ? null : String(row.executed_at),
    executionNote: row.execution_note == null ? null : String(row.execution_note),
  };
}
