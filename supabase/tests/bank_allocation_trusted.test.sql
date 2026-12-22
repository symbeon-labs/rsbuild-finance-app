begin;
-- Baixa com valor editavel (20261226000000): assinatura de 8 args.

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(14);

select has_function(
  'private', 'confirm_bank_title_allocation',
  array['uuid', 'uuid', 'uuid', 'text', 'uuid[]', 'text', 'text', 'bigint'],
  'private confirm_bank_title_allocation function exists'
);

select has_function(
  'public', 'confirm_bank_title_allocation',
  array['uuid', 'uuid', 'uuid', 'text', 'uuid[]', 'text', 'text', 'bigint'],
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
  not has_function_privilege('authenticated', 'public.confirm_bank_title_allocation(uuid,uuid,uuid,text,uuid[],text,text,bigint)', 'execute'),
  'authenticated cannot execute public confirm_bank_title_allocation'
);

select ok(
  has_function_privilege('service_role', 'public.confirm_bank_title_allocation(uuid,uuid,uuid,text,uuid[],text,text,bigint)', 'execute'),
  'service_role can execute public confirm_bank_title_allocation'
);

select ok(
  not has_function_privilege('authenticated', 'private.confirm_bank_title_allocation(uuid,uuid,uuid,text,uuid[],text,text,bigint)', 'execute'),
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
  (select pg_get_functiondef(p.oid) like '%p_amount_minor%'
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'confirm_bank_title_allocation'),
  'editable settlement amount parameter exists'
);

select ok(
  (select pg_get_functiondef(p.oid) like '%allocation_exceeds_movement_available%'
     and pg_get_functiondef(p.oid) like '%allocation_exceeds_title_balance%'
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'confirm_bank_title_allocation'),
  'editable amount is capped by movement available and title balance'
);

select ok(
  (select pg_get_functiondef(p.oid) like '%editable_amount_requires_single_movement%'
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'confirm_bank_title_allocation'),
  'editable amount requires a single movement'
);

select * from finish();
rollback;
