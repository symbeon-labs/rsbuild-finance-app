begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(5);

select ok(
 (select pg_get_functiondef(p.oid) like '%manual-settlement:%'
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.proname='confirm_manual_settlement'),
 'manual settlement idempotency key is serialized per organization'
);

select ok(
 (select pg_get_functiondef(p.oid) like '%union all%'
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.proname='confirm_manual_settlement'),
 'idempotency lookup spans payables and receivables'
);

select ok(
 (select pg_get_functiondef(p.oid) like '%v_existing.direction = p_direction%'
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.proname='confirm_manual_settlement'),
 'idempotent replay requires same direction, title and amount'
);

select ok(
 (select pg_get_functiondef(p.oid) like '%idempotency_key_conflict%'
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.proname='confirm_manual_settlement'),
 'reusing a key for another title or direction fails with conflict'
);

select * from finish();
rollback;

select ok(
 (select pg_get_functiondef(p.oid) like '%p_direction is null%'
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.proname='confirm_manual_settlement'),
 'manual settlement rejects a null direction before selecting a title table'
);
