begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

-- Lote 3 auditoria 2026-12-28: fila única Omie no banco.
-- Claim atômico, concorrente recusado nomeado, lock velho expirado,
-- finish só de running, outro tenant não é bloqueado.
select plan(12);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values ('b3b3b3b3-b3b3-4b3b-8b3b-b3b3b3b3b3b3','00000000-0000-0000-0000-000000000000','authenticated','authenticated','lote3-operator@test.invalid','',now(),now(),now())
on conflict (id) do nothing;

insert into public.organizations (id, legal_name, display_name, slug)
values
 ('b4444444-4444-4444-8444-444444444444','Lote3 QA Ltda','Lote3 QA','lote3_qa'),
 ('b5555555-5555-4555-8555-555555555555','Lote3 Outra Ltda','Lote3 Outra','lote3_outra_qa')
on conflict (id) do nothing;

-- 1. Claim cria run running e devolve o id.
select ok(
  public.claim_omie_sync_run(
    'b4444444-4444-4444-8444-444444444444', 'incremental',
    'b3b3b3b3-b3b3-4b3b-8b3b-b3b3b3b3b3b3', 'omie-title-sync-v2', '{}'::jsonb
  ) is not null,
  'claim creates the running lock run');

select is(
  (select count(*)::int from public.integration_runs
    where organization_id = 'b4444444-4444-4444-8444-444444444444'
      and target_system = 'omie' and status = 'running'),
  1, 'exactly one running omie run for the tenant');

-- 2. Segundo claim no mesmo tenant (outro modo) é recusado nomeado:
--    todos os modos compartilham a mesma fila.
select throws_ok(
  $$select public.claim_omie_sync_run(
    'b4444444-4444-4444-8444-444444444444', 'products',
    'b3b3b3b3-b3b3-4b3b-8b3b-b3b3b3b3b3b3', 'omie-title-sync-v2', '{}'::jsonb)$$,
  '55P03', null, 'concurrent claim in another mode is refused by name');

-- 3. Insert direto de segundo running viola o índice único parcial.
select throws_ok(
  $$insert into public.integration_runs
      (organization_id, target_system, adapter_version, mode, status, started_at)
    values ('b4444444-4444-4444-8444-444444444444','omie','v','read_only','running',now())$$,
  '23505', null, 'partial unique index bars a second running run');

-- 4. Outro tenant não é bloqueado pelo lock.
select ok(
  public.claim_omie_sync_run(
    'b5555555-5555-4555-8555-555555555555', 'history',
    'b3b3b3b3-b3b3-4b3b-8b3b-b3b3b3b3b3b3', 'omie-title-sync-v2', '{}'::jsonb
  ) is not null,
  'another tenant claims its own lock');

-- 5. Finish fecha o run e libera a fila; finish repetido é idempotente.
select is(
  public.finish_omie_sync_run(
    'b4444444-4444-4444-8444-444444444444',
    (select id from public.integration_runs
      where organization_id = 'b4444444-4444-4444-8444-444444444444'
        and target_system = 'omie' and status = 'running'),
    'succeeded', '{"pagination_complete":true}'::jsonb),
  true, 'finish transitions running to succeeded');

select is(
  public.finish_omie_sync_run(
    'b4444444-4444-4444-8444-444444444444',
    (select id from public.integration_runs
      where organization_id = 'b4444444-4444-4444-8444-444444444444'
        and target_system = 'omie' and status = 'succeeded'
      order by created_at desc limit 1),
    'failed', '{}'::jsonb),
  false, 'finish on a closed run does not overwrite the outcome');

select ok(
  public.claim_omie_sync_run(
    'b4444444-4444-4444-8444-444444444444', 'movements',
    'b3b3b3b3-b3b3-4b3b-8b3b-b3b3b3b3b3b3', 'omie-title-sync-v2', '{}'::jsonb
  ) is not null,
  'queue is free after finish');

-- 6. Lock velho (>15 min) expira no próximo claim, com trilha.
update public.integration_runs
set started_at = now() - interval '20 minutes'
where organization_id = 'b4444444-4444-4444-8444-444444444444'
  and target_system = 'omie' and status = 'running';

select ok(
  public.claim_omie_sync_run(
    'b4444444-4444-4444-8444-444444444444', 'full',
    'b3b3b3b3-b3b3-4b3b-8b3b-b3b3b3b3b3b3', 'omie-title-sync-v2', '{}'::jsonb
  ) is not null,
  'stale lock expires and a new claim succeeds');

select is(
  (select count(*)::int from public.integration_runs
    where organization_id = 'b4444444-4444-4444-8444-444444444444'
      and target_system = 'omie' and status = 'failed'
      and summary ->> 'lock_expired' = 'true'),
  1, 'expired lock is closed as failed with the reason recorded');

-- 7. Modo inválido e status de finish inválido recusam.
select throws_ok(
  $$select public.claim_omie_sync_run(
    'b5555555-5555-4555-8555-555555555555', 'modo_inventado',
    'b3b3b3b3-b3b3-4b3b-8b3b-b3b3b3b3b3b3', 'omie-title-sync-v2', '{}'::jsonb)$$,
  '22023', null, 'unknown sync mode is refused');

select throws_ok(
  $$select public.finish_omie_sync_run(
    'b5555555-5555-4555-8555-555555555555',
    (select id from public.integration_runs
      where organization_id = 'b5555555-5555-4555-8555-555555555555'
        and target_system = 'omie' and status = 'running'),
    'completed', '{}'::jsonb)$$,
  '22023', null, 'finish status outside the schema list is refused');

select * from finish();
rollback;
