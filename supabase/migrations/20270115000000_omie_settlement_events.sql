-- L2 — Baixas como evento (Plano de Extração Omie v2 §3.1, JX 2026-12-29).
--
-- PREPARADA, não aplicada automaticamente: aplicar somente com
-- autorização explícita de JX para esta migration nomeada, antes do
-- sync que grava eventos. Sem ela, o código novo não grava evento e o
-- registro atual (componentes agregados no título) segue como está.
--
-- Um evento por movimento ListarMovimentos ligado ao título. Campos
-- provados na fonte: data (dDtPagamento), juros/multa/desconto
-- (detalhes), acumulado/saldo (resumo). Total/principal por evento,
-- conta, forma e observação nascem null: sem campo provado na fonte,
-- nunca derivados. event_key é composta determinística provisória
-- (multiset) até o probe provar ID de movimento; unique por
-- organização torna re-sync idempotente (0 novos).
--
-- Risco: tabela nova, sem tocar títulos/decisões/baixas internas.
-- Rollback: drop table public.omie_settlement_events (eventos são
-- re-extraíveis da Omie; nenhum outro dado depende dela nesta camada).

create table if not exists public.omie_settlement_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  side text not null check (side in ('payable', 'receivable')),
  omie_title_id bigint not null check (omie_title_id > 0),
  title_dedup_key text not null,
  event_key text not null,
  settlement_date date,
  interest_minor bigint not null default 0 check (interest_minor >= 0),
  fine_minor bigint not null default 0 check (fine_minor >= 0),
  discount_minor bigint not null default 0 check (discount_minor >= 0),
  total_minor bigint check (total_minor is null or total_minor >= 0),
  principal_minor bigint check (principal_minor is null or principal_minor >= 0),
  accumulated_paid_minor bigint check (accumulated_paid_minor is null or accumulated_paid_minor >= 0),
  open_balance_minor bigint check (open_balance_minor is null or open_balance_minor >= 0),
  account_code bigint,
  payment_method text,
  observation text,
  source_fields jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, event_key)
);

create index if not exists omie_settlement_events_title_idx
  on public.omie_settlement_events (organization_id, side, omie_title_id, settlement_date);
create index if not exists omie_settlement_events_date_idx
  on public.omie_settlement_events (organization_id, settlement_date);

alter table public.omie_settlement_events enable row level security;
-- Sem policies para authenticated: leitura e escrita só pelas rotas do
-- servidor (service role), fail-closed como export_templates.
revoke all on public.omie_settlement_events from anon, authenticated;

comment on table public.omie_settlement_events is
  'L2: baixa Omie como evento (ListarMovimentos), um por movimento ligado ao título. Total/principal/conta/forma null até campo provado na fonte; event_key composta provisória, re-sync idempotente.';
