-- Custo Omie na Precificação: CMC (nCMC) e última compra (nPrecoUltComp)
-- da posição de estoque, somente leitura. Null = sem custo/sem permissão.
alter table public.erp_products
  add column if not exists cost_cmc_minor bigint check (cost_cmc_minor is null or cost_cmc_minor > 0),
  add column if not exists last_purchase_minor bigint check (last_purchase_minor is null or last_purchase_minor > 0),
  add column if not exists stock_balance numeric,
  add column if not exists cost_synced_at timestamptz;
