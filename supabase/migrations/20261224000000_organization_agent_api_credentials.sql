-- Agent API credentials configured from the RSBUILD governance panel.
-- One credential per organization + agent; the client workspace never sees it.
begin;

create table if not exists public.organization_agent_api_credentials (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  agent_slug text not null default 'rubi',
  provider text not null check (provider in ('groq', 'gemini', 'openrouter')),
  model text not null,
  api_key_encrypted text not null,
  api_key_hint text not null,
  status text not null default 'configured' check (status in ('configured', 'verified', 'error', 'disabled')),
  last_verified_at timestamptz,
  last_error text,
  updated_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, agent_slug)
);

alter table public.organization_agent_api_credentials enable row level security;

-- Zero direct client access: server routes only, platform administrator only.
revoke all on public.organization_agent_api_credentials from anon, authenticated;

commit;
