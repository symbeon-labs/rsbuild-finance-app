create table public.erp_products (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  snapshot_id uuid not null,
  omie_code text not null,
  description text not null,
  unit_price_minor bigint not null default 0 check (unit_price_minor >= 0),
  unit text, ncm text, ean text,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, snapshot_id) references public.erp_snapshots(organization_id, id) on delete cascade
);
create index erp_products_snapshot_idx on public.erp_products(organization_id, snapshot_id, omie_code);
alter table public.erp_products enable row level security;
create policy "members read erp products" on public.erp_products for select to authenticated
using (exists (select 1 from public.organization_memberships m where m.organization_id = erp_products.organization_id and m.user_id = (select auth.uid())));
create policy "operators create erp products" on public.erp_products for insert to authenticated
with check (exists (select 1 from public.organization_memberships m where m.organization_id = erp_products.organization_id and m.user_id = (select auth.uid()) and m.role in ('owner','admin','operator')));
