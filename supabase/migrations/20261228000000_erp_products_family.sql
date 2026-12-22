-- Família do produto Omie na Precificação: descricao_familia/codigo_familia
-- do ListarProdutos, somente leitura. Null = produto sem família no Omie.
alter table public.erp_products
  add column if not exists family_code text,
  add column if not exists family_name text;
create index if not exists erp_products_family_idx
  on public.erp_products(organization_id, snapshot_id, family_name);
