"use client";

export type ProjectTask = {
  id: string;
  title: string;
  description: string;
  acceptance_criteria: string;
  responsible_label: string;
  status: string;
  priority: string;
  due_date: string | null;
  demand_source?: string;
  estimated_hours?: number | null;
  actual_hours?: number | null;
  billing_rate_minor?: number | null;
  sla_deadline?: string | null;
  billed_amount_minor?: number | null;
};

export type ProjectSprint = {
  id: string;
  sprint_number: number;
  title: string;
  objective: string;
  completion_criteria: string;
  status: string;
  start_date: string | null;
  end_date: string | null;
  project_tasks: ProjectTask[];
  project_deliverables: {
    id: string;
    title: string;
    description: string;
    acceptance_criteria: string;
    version_label: string;
    status: string;
    resource_url: string | null;
  }[];
};

export type ProjectDependency = {
  id: string;
  title: string;
  description: string;
  dependency_type: string;
  status: string;
  responsible_label: string;
  due_date: string | null;
  evidence_url: string | null;
};

export type Project = {
  id: string;
  project_key: string;
  name: string;
  client_display_name: string;
  client_organization_id?: string;
  managing_organization_id?: string;
  description: string;
  status: string;
  start_date: string | null;
  target_date: string | null;
  engagement_type?: string;
  budget_minor?: number | null;
  currency?: string;
  contract_start_date?: string | null;
  contract_end_date?: string | null;
  billing_model?: string | null;
  hourly_rate_minor?: number | null;
  can_contribute?: boolean;
  project_sprints: ProjectSprint[];
  project_dependencies: ProjectDependency[];
};

export const dependencyTypeLabels: Record<string, string> = {
  client_input: "Insumo do cliente",
  access: "Acesso / credencial",
  decision: "Decisão / aprovação",
  external_service: "Fornecedor externo",
  technical: "Dependência técnica",
  other: "Outra"
};

export const statusLabels: Record<string, string> = {
  planning: "Planejamento",
  active: "Em andamento",
  blocked: "Bloqueado",
  completed: "Concluído",
  archived: "Arquivado",
  planned: "Planejada",
  cancelled: "Cancelada",
  todo: "A fazer",
  in_progress: "Em andamento",
  review: "Em revisão",
  done: "Concluída",
  open: "Em aberto",
  waiting: "Aguardando",
  received: "Recebida",
  waived: "Dispensada",
  draft: "Rascunho",
  submitted: "Submetido",
  accepted: "Aceito",
  changes_requested: "Ajustes solicitados"
};

export const priorityBadges: Record<string, { label: string; color: string; bg: string }> = {
  critical: { label: "Crítica", color: "#DC2626", bg: "#FEE2E2" },
  high: { label: "Alta", color: "#D97706", bg: "#FEF3C7" },
  normal: { label: "Normal", color: "#2563EB", bg: "#EFF6FF" },
  low: { label: "Baixa", color: "#6B7280", bg: "#F3F4F6" }
};
