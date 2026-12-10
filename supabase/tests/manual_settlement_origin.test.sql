begin;

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(13);

select has_column('public', 'settlements', 'settlement_origin', 'settlements records settlement origin');
select has_column('public', 'payable_payment_allocations', 'settlement_origin', 'payable allocations record settlement origin');

select has_function(
  'private', 'confirm_manual_settlement',
  array['uuid', 'uuid', 'uuid', 'text', 'bigint', 'date', 'text', 'text'],
  'private confirm_manual_settlement function exists'
);

select has_function(
  'public', 'confirm_manual_settlement',
  array['uuid', 'uuid', 'uuid', 'text', 'bigint', 'date', 'text', 'text'],
  'public confirm_manual_settlement wrapper exists'
);

select ok(
  exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'confirm_manual_settlement'
      and p.prosecdef = true
  ),
  'private confirm_manual_settlement is security definer'
);

select ok(
  not has_function_privilege('authenticated', 'public.confirm_manual_settlement(uuid,uuid,uuid,text,bigint,date,text,text)', 'execute'),
  'authenticated cannot execute public confirm_manual_settlement'
);

select ok(
  has_function_privilege('service_role', 'public.confirm_manual_settlement(uuid,uuid,uuid,text,bigint,date,text,text)', 'execute'),
  'service_role can execute public confirm_manual_settlement'
);

select ok(
  not has_function_privilege('authenticated', 'private.confirm_manual_settlement(uuid,uuid,uuid,text,bigint,date,text,text)', 'execute'),
  'authenticated cannot execute private confirm_manual_settlement'
);

select ok(
  (select pg_get_functiondef(p.oid) like '%service_role%'
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'confirm_manual_settlement'),
  'private function enforces trusted backend role'
);

select ok(
  (select pg_get_functiondef(p.oid) like '%owner%admin%'
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'confirm_manual_settlement'),
  'private function enforces owner/admin membership'
);

select ok(
  (select pg_get_functiondef(p.oid) like '%settlement_exceeds_title_balance%'
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'confirm_manual_settlement'),
  'confirm_manual_settlement rejects amount above title balance'
);

select ok(
  (select pg_get_functiondef(p.oid) like '%idempotency_key_conflict%'
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'confirm_manual_settlement'),
  'confirm_manual_settlement detects idempotency key conflicts'
);

select ok(
  (select pg_get_functiondef(p.oid) like '%for update%'
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'confirm_manual_settlement'),
  'confirm_manual_settlement locks title row'
);

select * from finish();
rollback;
