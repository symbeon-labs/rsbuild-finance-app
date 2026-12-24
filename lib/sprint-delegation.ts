// Delegação de sprint a agente: escopo fechado, aprovação humana,
// entrega só com evidência. Estado puro e testável.

export const DELEGATION_AGENT_KINDS = ["rubi_central", "rubi_workspace", "external_agent"] as const;
export type DelegationAgentKind = (typeof DELEGATION_AGENT_KINDS)[number];

export const DELEGATION_STATUSES = [
  "proposed", "approved", "active", "blocked", "escalated",
  "delivered", "accepted", "changes_requested", "rejected", "cancelled"
] as const;
export type DelegationStatus = (typeof DELEGATION_STATUSES)[number];

export const agentKindLabels: Record<DelegationAgentKind, string> = {
  rubi_central: "Rubi Central",
  rubi_workspace: "Rubi do Workspace",
  external_agent: "Agente externo"
};

export const delegationStatusLabels: Record<DelegationStatus, string> = {
  proposed: "Proposta — aguardando aprovação",
  approved: "Aprovada — pode começar",
  active: "Em execução",
  blocked: "Bloqueada",
  escalated: "Escalada à Rubi Central",
  delivered: "Entregue — aguardando aceite",
  accepted: "Aceita",
  changes_requested: "Ajustes solicitados",
  rejected: "Rejeitada",
  cancelled: "Cancelada"
};

export interface DelegationScopeInput {
  objective: string;
  workspaceOrganizationId: string;
  allowed: string;
  forbidden: string;
  dueDate: string | null;
  doneCriteria: string;
  agentKind: string;
  agentLabel: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function validateDelegationScope(input: DelegationScopeInput): string | null {
  if (!input.objective.trim() || input.objective.length > 2000) return "objective_required";
  if (!UUID.test(input.workspaceOrganizationId)) return "workspace_required";
  if (!input.allowed.trim() || input.allowed.length > 3000) return "allowed_required";
  if (!input.forbidden.trim() || input.forbidden.length > 3000) return "forbidden_required";
  if (!input.doneCriteria.trim() || input.doneCriteria.length > 3000) return "done_criteria_required";
  if (!DELEGATION_AGENT_KINDS.includes(input.agentKind as DelegationAgentKind)) return "agent_kind_invalid";
  if (input.agentKind === "external_agent" && !input.agentLabel.trim()) return "agent_label_required";
  if (input.agentLabel.length > 120) return "agent_label_too_long";
  if (input.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) return "due_date_invalid";
  return null;
}

// Transições permitidas. Aprovado != executado; entregue != aceito.
// Quem propõe não aprova (checado na rota com o ator).
const TRANSITIONS: Record<DelegationStatus, DelegationStatus[]> = {
  proposed: ["approved", "rejected", "cancelled"],
  approved: ["active", "blocked", "escalated", "cancelled"],
  active: ["blocked", "escalated", "delivered", "cancelled"],
  blocked: ["active", "escalated", "cancelled"],
  escalated: ["active", "blocked", "cancelled"],
  delivered: ["accepted", "changes_requested"],
  changes_requested: ["active", "escalated", "cancelled"],
  accepted: [],
  rejected: [],
  cancelled: []
};

export function canTransitionDelegation(from: string, to: string): boolean {
  return (TRANSITIONS[from as DelegationStatus] ?? []).includes(to as DelegationStatus);
}

// Entrega exige evidência verificável: link ou referência de registro.
export function validateDeliveryEvidence(evidence: string): string | null {
  const value = evidence.trim();
  if (!value || value.length > 2000) return "evidence_required";
  return null;
}
