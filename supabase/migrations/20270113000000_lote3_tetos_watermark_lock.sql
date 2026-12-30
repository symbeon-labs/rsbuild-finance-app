-- Lote 3/5 auditoria 2026-12-28 — tetos/watermark/lock.
-- Fila única Omie no banco: um run omie "running" por organização
-- (índice único parcial), reivindicação atômica por RPC cobrindo todos
-- os modos/rotas que chamam o Omie, lock velho expirado com trilha e
-- concorrente recusado nomeado (omie_sync_in_progress). Antes o lock
-- era Map em processo + leitura de run: corrida entre instâncias
-- passava e modos sem run não seguravam nada.
begin;

-- Limpeza pré-índice: run "running" velho (>15 min; a rota morre em
-- 60s) é lock abandonado, não sincronização viva. Fecha como failed
-- com o motivo no summary, sem apagar histórico.
update public.integration_runs
set status = 'failed',
    finished_at = now(),
    summary = summary || jsonb_build_object(
      'lock_expired', true,
      'lock_expired_reason', 'running_older_than_15min_before_unique_index'
    )
where target_system = 'omie'
  and status = 'running'
  and coalesce(started_at, created_at) < now() - interval '15 minutes';

-- Se ainda houver duplicados vivos por organização (corrida antiga),
-- mantém o mais recente e fecha os demais nomeados.
with ranked as (
  select id,
         row_number() over (
           partition by organization_id
           order by coalesce(started_at, created_at) desc, created_at desc
         ) as rn
  from public.integration_runs
  where target_system = 'omie' and status = 'running'
)
update public.integration_runs r
set status = 'failed',
    finished_at = now(),
    summary = r.summary || jsonb_build_object(
      'lock_expired', true,
      'lock_expired_reason', 'duplicate_running_before_unique_index'
    )
from ranked
where ranked.id = r.id and ranked.rn > 1;

create unique index if not exists integration_runs_omie_one_running_per_org
  on public.integration_runs (organization_id)
  where target_system = 'omie' and status = 'running';

comment on index public.integration_runs_omie_one_running_per_org is
  'Lote 3 auditoria: fila unica Omie — um run running por organizacao; claim via claim_omie_sync_run.';

-- Reivindica o lock: expira lock velho do tenant e insere o run
-- "running" na mesma transação. O índice único parcial é a trava real
-- entre instâncias; violação vira recusa nomeada, nunca espera cega.
create or replace function public.claim_omie_sync_run(
  p_organization_id uuid,
  p_mode text,
  p_actor_id uuid,
  p_adapter_version text,
  p_summary jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run_id uuid;
begin
  if p_mode not in (
    'incremental', 'full', 'history', 'movements', 'products',
    'products-costs', 'products-price-tables', 'products-prices',
    'credential_validation', 'omie_mcp_query'
  ) then
    raise exception 'omie_sync_mode_invalid' using errcode = '22023';
  end if;

  update public.integration_runs
  set status = 'failed',
      finished_at = now(),
      summary = summary || jsonb_build_object(
        'lock_expired', true,
        'lock_expired_reason', 'running_older_than_15min'
      )
  where organization_id = p_organization_id
    and target_system = 'omie'
    and status = 'running'
    and coalesce(started_at, created_at) < now() - interval '15 minutes';

  begin
    insert into public.integration_runs (
      organization_id, target_system, adapter_version, mode, status,
      started_at, created_by, summary
    ) values (
      p_organization_id, 'omie', p_adapter_version, 'read_only', 'running',
      now(), p_actor_id,
      coalesce(p_summary, '{}'::jsonb) || jsonb_build_object(
        'sync_mode', p_mode,
        'lock', 'database_unique_running'
      )
    )
    returning id into v_run_id;
  exception when unique_violation then
    raise exception 'omie_sync_in_progress' using errcode = '55P03';
  end;

  return v_run_id;
end;
$$;
revoke all on function public.claim_omie_sync_run(uuid, text, uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.claim_omie_sync_run(uuid, text, uuid, text, jsonb)
  to service_role;

-- Fecha o lock: só "running" transiciona; summary mescla sem apagar o
-- que o claim gravou. Retorna false se já estava fechado (idempotente).
create or replace function public.finish_omie_sync_run(
  p_organization_id uuid,
  p_run_id uuid,
  p_status text,
  p_summary jsonb default '{}'::jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated integer;
begin
  if p_status not in ('succeeded', 'partial', 'failed') then
    raise exception 'omie_sync_finish_status_invalid' using errcode = '22023';
  end if;
  update public.integration_runs
  set status = p_status,
      finished_at = now(),
      summary = summary || coalesce(p_summary, '{}'::jsonb)
  where id = p_run_id
    and organization_id = p_organization_id
    and target_system = 'omie'
    and status = 'running';
  get diagnostics v_updated = row_count;
  return v_updated = 1;
end;
$$;
revoke all on function public.finish_omie_sync_run(uuid, uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.finish_omie_sync_run(uuid, uuid, text, jsonb)
  to service_role;

commit;
