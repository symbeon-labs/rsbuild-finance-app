-- Delegação de sprint a agente com escopo fechado (gate: aplicar antes de usar a UI).
create table public.project_sprint_delegations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  sprint_id uuid not null,
  workspace_organization_id uuid not null references public.organizations(id) on delete restrict,
  objective text not null check (char_length(objective) between 1 and 2000),
  allowed text not null check (char_length(allowed) between 1 and 3000),
  forbidden text not null check (char_length(forbidden) between 1 and 3000),
  done_criteria text not null check (char_length(done_criteria) between 1 and 3000),
  due_date date,
  agent_kind text not null check (agent_kind in ('rubi_central','rubi_workspace','external_agent')),
  agent_label text not null default '' check (char_length(agent_label) <= 120),
  status text not null default 'proposed'
    check (status in ('proposed','approved','active','blocked','escalated','delivered','accepted','changes_requested','rejected','cancelled')),
  evidence text not null default '' check (char_length(evidence) <= 2000),
  progress_note text not null default '' check (char_length(progress_note) <= 2000),
  proposed_by uuid references auth.users(id),
  approved_by uuid references auth.users(id),
  approved_at timestamptz,
  delivered_at timestamptz,
  accepted_by uuid references auth.users(id),
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (project_id, sprint_id)
    references public.project_sprints(project_id, id) on delete cascade,
  check (agent_kind <> 'external_agent' or char_length(trim(agent_label)) > 0),
  check (status <> 'delivered' or char_length(trim(evidence)) > 0),
  check (status <> 'accepted' or char_length(trim(evidence)) > 0)
);
create index project_sprint_delegations_sprint_idx
  on public.project_sprint_delegations(sprint_id, status, created_at desc);

alter table public.project_sprint_delegations enable row level security;
-- Sem policies para authenticated: acesso só pela rota do servidor
-- (owner/admin RSBUILD), fail-closed. Service role ignora RLS.
revoke all on public.project_sprint_delegations from anon, authenticated;
