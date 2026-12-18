-- Per-organization ERP data-encryption keys (DEKs), wrapped by the infrastructure KEK.
-- The table is intentionally inaccessible to anon/authenticated roles.
create table if not exists public.organization_erp_keyrings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null unique references public.organizations(id) on delete cascade,
  dek_wrapped text not null,
  key_version integer not null default 1 check (key_version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.organization_erp_keyrings enable row level security;
revoke all on public.organization_erp_keyrings from anon, authenticated;
