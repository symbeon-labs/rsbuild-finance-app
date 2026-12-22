-- Tabelas de preço Omie (Varejo/Atacado etc.) na Precificação:
-- ListarTabelasPreco + ListarTabelaItens (nValorTabela), somente leitura.
-- Uma linha por produto x tabela, ligada ao snapshot de produtos.
create table public.erp_product_prices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  snapshot_id uuid not null,
  table_code text not null,
  table_name text not null,
  table_active boolean not null default true,
  omie_code text not null,
  price_minor bigint not null check (price_minor > 0),
  original_minor bigint check (original_minor is null or original_minor > 0),
  manual boolean not null default false,
  created_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, snapshot_id, table_code, omie_code),
  foreign key (organization_id, snapshot_id) references public.erp_snapshots(organization_id, id) on delete cascade
);
create index erp_product_prices_snapshot_idx
  on public.erp_product_prices(organization_id, snapshot_id, table_code, omie_code);
alter table public.erp_product_prices enable row level security;
create policy "members read erp product prices" on public.erp_product_prices for select to authenticated
using (exists (select 1 from public.organization_memberships m where m.organization_id = erp_product_prices.organization_id and m.user_id = (select auth.uid())));
create policy "operators create erp product prices" on public.erp_product_prices for insert to authenticated
with check (exists (select 1 from public.organization_memberships m where m.organization_id = erp_product_prices.organization_id and m.user_id = (select auth.uid()) and m.role in ('owner','admin','operator')));
