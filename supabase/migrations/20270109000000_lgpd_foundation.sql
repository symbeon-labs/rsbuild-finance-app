-- Camada LGPD: configurações de privacidade por workspace, consentimentos,
-- solicitações do titular e incidentes. Gate: aplicar antes de usar o
-- painel; sem a migration a rota responde indisponível e nada é apagado.
create table public.organization_privacy_settings (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  controller_name text,
  dpo_name text,
  dpo_email text check (dpo_email is null or position('@' in dpo_email) > 1),
  privacy_notice_version text not null default 'v1',
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);

create table public.lgpd_consents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  subject_ref text not null check (char_length(trim(subject_ref)) between 1 and 200),
  purpose text not null check (purpose in ('whatsapp_leitura','whatsapp_documentos','auditoria_diaria','comunicacoes_operacionais')),
  granted boolean not null,
  source text not null default 'plataforma',
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  created_by uuid references auth.users(id)
);
create index lgpd_consents_org_idx on public.lgpd_consents(organization_id, purpose, granted_at desc);

create table public.lgpd_data_subject_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  right_type text not null check (right_type in ('confirmacao_acesso','correcao','anonimizacao_bloqueio_eliminacao','portabilidade','eliminacao_consentimento','informacao_compartilhamento','revogacao_consentimento')),
  subject_ref text not null check (char_length(trim(subject_ref)) between 1 and 200),
  status text not null default 'recebida' check (status in ('recebida','em_analise','atendida','recusada_fundamentada','cancelada')),
  received_at timestamptz not null default now(),
  due_at timestamptz not null,
  decided_at timestamptz,
  decided_by uuid references auth.users(id),
  decision_note text,
  created_by uuid references auth.users(id)
);
create index lgpd_requests_org_idx on public.lgpd_data_subject_requests(organization_id, status, due_at);

create table public.lgpd_incidents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 240),
  description text,
  detected_at timestamptz not null default now(),
  notification_due_at timestamptz not null,
  notified_at timestamptz,
  status text not null default 'em_analise' check (status in ('em_analise','notificado','encerrado')),
  created_by uuid references auth.users(id)
);
create index lgpd_incidents_org_idx on public.lgpd_incidents(organization_id, status, detected_at desc);

alter table public.organization_privacy_settings enable row level security;
alter table public.lgpd_consents enable row level security;
alter table public.lgpd_data_subject_requests enable row level security;
alter table public.lgpd_incidents enable row level security;
-- Sem policies para authenticated: acesso só pelas rotas do servidor
-- (governança owner/admin), fail-closed. Exclusão de dado real não é
-- executada por esta camada.
revoke all on public.organization_privacy_settings from anon, authenticated;
revoke all on public.lgpd_consents from anon, authenticated;
revoke all on public.lgpd_data_subject_requests from anon, authenticated;
revoke all on public.lgpd_incidents from anon, authenticated;
