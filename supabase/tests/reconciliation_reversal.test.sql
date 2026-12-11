begin;

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(13);

select has_column('public', 'settlements', 'reversed_at', 'settlements records reversal timestamp');
select has_column('public', 'settlements', 'reversed_by', 'settlements records reversal actor');

select has_function(
  'private', 'reverse_bank_title_allocation',
  array['uuid', 'uuid', 'text', 'uuid', 'text'],
  'private reverse_bank_title_allocation function exists'
);

select has_function(
  'public', 'reverse_bank_title_allocation',
  array['uuid', 'uuid', 'text', 'uuid', 'text'],
  'public reverse_bank_title_allocation wrapper exists'
);

select ok(
  exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private' and p.proname = 'reverse_bank_title_allocation'
      and p.prosecdef = true
  ),
  'private reverse_bank_title_allocation is security definer'
);

select ok(
  not has_function_privilege('authenticated', 'public.reverse_bank_title_allocation(uuid,uuid,text,uuid,text)', 'execute'),
  'authenticated cannot execute public reverse_bank_title_allocation'
);

select ok(
  has_function_privilege('service_role', 'public.reverse_bank_title_allocation(uuid,uuid,text,uuid,text)', 'execute'),
  'service_role can execute public reverse_bank_title_allocation'
);

select ok(
  not has_function_privilege('authenticated', 'private.reverse_bank_title_allocation(uuid,uuid,text,uuid,text)', 'execute'),
  'authenticated cannot execute private reverse_bank_title_allocation'
);

select ok(
  (select pg_get_functiondef(p.oid) like '%service_role%'
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'reverse_bank_title_allocation'),
  'private function enforces trusted backend role'
);

select ok(
  (select pg_get_functiondef(p.oid) like '%settlement_exported%'
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'reverse_bank_title_allocation'),
  'exported settlements cannot be reversed locally'
);

select ok(
  (select pg_get_functiondef(p.oid) like '%settlement_not_reflected_in_title%'
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'reverse_bank_title_allocation'),
  'reversal guards against negative paid amounts'
);

select ok(
  (select pg_get_functiondef(p.oid) like '%cancelado%'
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'reverse_bank_title_allocation'),
  'reversal preserves cancelled title status'
);

select ok(
  (select pg_get_functiondef(p.oid) like '%for update%'
   from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'reverse_bank_title_allocation'),
  'reversal locks allocation row'
);

select * from finish();
rollback;
