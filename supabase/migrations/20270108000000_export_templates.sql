-- Modelos de planilha de exportação por empresa + trava de reimportação.
-- Gate: aplicar antes de usar upload de modelo; sem a migration a UI
-- mostra indisponível e a exportação Omie padrão segue funcionando.
create table public.organization_export_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  side text not null check (side in ('payable','receivable')),
  name text not null check (char_length(trim(name)) between 1 and 160),
  version integer not null check (version >= 1),
  file_name text not null check (char_length(file_name) between 1 and 240),
  storage_bucket text not null,
  storage_path text not null,
  sheet_name text not null,
  header_row integer not null check (header_row >= 1),
  columns jsonb not null,
  is_active boolean not null default true,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (organization_id, side, version)
);
create index organization_export_templates_org_idx
  on public.organization_export_templates(organization_id, side, is_active, version desc);

-- Registro de cada arquivo gerado: a impressão digital trava gerar (e
-- importar) o mesmo lote duas vezes sem confirmação explícita.
create table public.organization_export_generations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  side text not null check (side in ('payable','receivable')),
  template_key text not null,
  fingerprint text not null check (char_length(fingerprint) = 64),
  decision_keys jsonb not null,
  rows integer not null check (rows >= 0),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (organization_id, fingerprint)
);
create index organization_export_generations_org_idx
  on public.organization_export_generations(organization_id, created_at desc);

alter table public.organization_export_templates enable row level security;
alter table public.organization_export_generations enable row level security;
-- Sem policies para authenticated: acesso só pelas rotas do servidor
-- (governança owner/admin para modelo), fail-closed.
revoke all on public.organization_export_templates from anon, authenticated;
revoke all on public.organization_export_generations from anon, authenticated;
