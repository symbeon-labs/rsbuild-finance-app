begin;

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(13);

select has_function(
  'private', 'confirm_bank_title_allocation',
  array['uuid', 'uuid', 'uuid', 'text', 'uuid[]', 'text', 'text', 'bigint', 'bigint', 'bigint'],
  'private confirm_bank_title_allocation function exists'
);

select has_function(
  'public', 'confirm_bank_title_allocation',
  array['uuid', 'uuid', 'uuid', 'text', 'uuid[]', 'text', 'text', 'bigint', 'bigint', 'bigint'],
  'public confirm_bank_title_allocation wrapper exists'
);

select ok(
  exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'confirm_bank_title_allocation'
      and p.prosecdef = true
  ),
  'private confirm_bank_title_allocation is security definer'
);

select ok(
  not has_function_privilege('authenticated', 'public.confirm_bank_title_allocation(uuid,uuid,uuid,text,uuid[],text,text,bigint,bigint,bigint)', 'execute'),
  'authenticated cannot execute public confirm_bank_title_allocation'
);

select ok(
  has_function_privilege('service_role', 'public.confirm_bank_title_allocation(uuid,uuid,uuid,text,uuid[],text,text,bigint,bigint,bigint)', 'execute'),
  'service_role can execute public confirm_bank_title_allocation'
);

select ok(
  not has_function_privilege('authenticated', 'private.confirm_bank_title_allocation(uuid,uuid,uuid,text,uuid[],text,text,bigint,bigint,bigint)', 'execute'),
  'authenticated cannot execute private confirm_bank_title_allocation'
);

select ok(
  (select pg_get_functiondef(p.oid) like '%service_role%'
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'confirm_bank_title_allocation'),
  'private function enforces trusted backend role'
);

select ok(
  (select pg_get_functiondef(p.oid) like '%operator%'
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'confirm_bank_title_allocation'),
  'private function allows operator membership for bank-backed allocation'
);

select ok(
  (select pg_get_functiondef(p.oid) like '%idempotency_key_required%'
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'confirm_bank_title_allocation'),
  'allocation still requires idempotency key'
);

select ok(
  (select pg_get_functiondef(p.oid) like '%movement_direction_mismatch%'
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'confirm_bank_title_allocation'),
  'allocation still validates movement direction'
);

select ok(
  (select pg_get_functiondef(p.oid) like '%for update%'
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'confirm_bank_title_allocation'),
  'allocation still locks title and movements'
);

select ok(
  (select pg_get_functiondef(p.oid) like '%settlement_composition_mismatch%'
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'confirm_bank_title_allocation'),
  'allocation validates settlement composition (principal + juros + multa - desconto)'
);

select ok(
  (select pg_get_functiondef(p.oid) like '%settlement_interest_minor%'
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'confirm_bank_title_allocation'),
  'allocation persists settlement interest for the official return'
);

select * from finish();
rollback;
