-- Precificação: aprovação registrada de mudança de preço.
-- Proposta → decisão por alçada (admin/owner) → registro em audit_events.
-- Aprovado ≠ executado: nada aqui escreve no Omie nem altera o preço do
-- registro local (erp_products/erp_product_prices seguem somente leitura
-- do Omie). Execução = aplicar no Omie manualmente e marcar depois.
-- Idempotente: reaplicar é inofensivo.

create table if not exists public.price_change_proposals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  omie_code text not null,
  description text not null,
  -- null = preço de cadastro; preenchido = preço da tabela selecionada.
  table_code text,
  table_name text,
  current_price_minor bigint not null check (current_price_minor >= 0),
  proposed_price_minor bigint not null check (proposed_price_minor > 0),
  -- Bases de custo no momento da proposta (snapshot honesto; null = sem base).
  cost_cmc_minor bigint check (cost_cmc_minor is null or cost_cmc_minor > 0),
  last_purchase_minor bigint check (last_purchase_minor is null or last_purchase_minor > 0),
  required_role text not null check (required_role in ('admin', 'owner')),
  tier_reasons jsonb not null default '[]'::jsonb,
  reason text not null check (length(trim(reason)) > 0),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'cancelled', 'executed')),
  proposed_by uuid not null references auth.users(id),
  proposed_at timestamptz not null default now(),
  decided_by uuid references auth.users(id),
  decided_at timestamptz,
  decision_note text,
  executed_by uuid references auth.users(id),
  executed_at timestamptz,
  execution_note text,
  check (proposed_price_minor <> current_price_minor),
  check ((status in ('approved', 'rejected', 'executed')) = (decided_by is not null)),
  check ((status = 'executed') = (executed_by is not null))
);

-- Uma proposta pendente por produto × tabela: duplicar pendência esconde decisão.
create unique index if not exists price_change_proposals_one_pending_idx
  on public.price_change_proposals (organization_id, omie_code, coalesce(table_code, ''))
  where status = 'pending';

create index if not exists price_change_proposals_org_status_idx
  on public.price_change_proposals (organization_id, status, proposed_at desc);

alter table public.price_change_proposals enable row level security;

-- Leitura: membros da organização (a tela mostra a fila de decisão).
drop policy if exists "members read price proposals" on public.price_change_proposals;
create policy "members read price proposals" on public.price_change_proposals
  for select to authenticated
  using (exists (
    select 1 from public.organization_memberships m
    where m.organization_id = price_change_proposals.organization_id
      and m.user_id = (select auth.uid())
  ));

-- Escrita só pelo servidor (service role) depois da checagem de papel,
-- alçada e segregação na rota: nenhuma policy de insert/update/delete
-- para authenticated — tela que esconde não é regra que protege.
