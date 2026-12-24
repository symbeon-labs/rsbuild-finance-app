-- MCP oficial da Omie — fundação governada, somente leitura, QA primeiro.
-- Token OAuth cifrado no cofre da organização; cliente nunca vê segredo.
-- Gate QA: conexão só nasce em organização QA até homologação/promoção.

create table if not exists public.omie_mcp_connections (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  status text not null default 'disconnected'
    check (status in ('disconnected', 'connected', 'expired')),
  access_token_encrypted text,
  refresh_token_encrypted text,
  token_expires_at timestamptz,
  scope text not null default 'read_only' check (scope = 'read_only'),
  connected_by uuid,
  connected_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.omie_mcp_calls (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  operation text not null,
  outcome text not null check (outcome in ('allowed', 'refused', 'failed')),
  refusal text,
  created_at timestamptz not null default now()
);

create index if not exists omie_mcp_calls_org_day_idx
  on public.omie_mcp_calls (organization_id, created_at desc);

alter table public.omie_mcp_connections enable row level security;
alter table public.omie_mcp_calls enable row level security;
-- Sem políticas para authenticated/anon: só service role (servidor governado).
