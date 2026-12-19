-- Mapeamento de taxas bancárias por organização/instituição/operação.
-- A conciliação confere taxa esperada x cobrada; sem linha aqui, a taxa é
-- apenas classificada (DRE), nunca conferida.
create table if not exists public.bank_fee_schedules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  institution_code text not null,
  institution_name text not null,
  operation text not null,
  description_pattern text not null,
  fee_kind text not null check (fee_kind in ('fixed', 'percent', 'percent_with_cap', 'observed')),
  fee_amount_minor integer,
  fee_percent numeric(8,4),
  fee_cap_minor integer,
  source text not null default 'observed' check (source in ('contract', 'observed', 'manual')),
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, institution_code, operation)
);

alter table public.bank_fee_schedules enable row level security;

drop policy if exists bank_fee_schedules_member_read on public.bank_fee_schedules;
create policy bank_fee_schedules_member_read
  on public.bank_fee_schedules for select
  using (exists (
    select 1 from public.organization_memberships m
    where m.organization_id = bank_fee_schedules.organization_id
      and m.user_id = auth.uid()
  ));

revoke insert, update, delete on public.bank_fee_schedules from anon, authenticated;
grant select on public.bank_fee_schedules to authenticated;
grant all on public.bank_fee_schedules to service_role;

comment on table public.bank_fee_schedules is
  'Taxas bancárias esperadas por instituição/operação para conferência na conciliação.';
