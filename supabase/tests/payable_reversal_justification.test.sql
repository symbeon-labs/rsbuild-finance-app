begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(4);

select has_function('private','reverse_bank_title_allocation','trusted reversal function exists');

select ok(
 (select pg_get_functiondef(p.oid) like '%ESTORNO: %'
         and pg_get_functiondef(p.oid) like '%observation = left%'
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.proname='reverse_bank_title_allocation'),
 'reversal function persists the justification into allocation observation'
);

select ok(
 (select pg_get_functiondef(p.oid) like '%payable_payment_allocations%'
         and pg_get_functiondef(p.oid) like '%reversed_by = p_actor_id%'
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.proname='reverse_bank_title_allocation'),
 'payable reversal state and actor attribution remain recorded'
);

select * from finish();
rollback;

select ok(
 (select pg_get_functiondef(p.oid) like '%p_direction is null%'
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.proname='reverse_bank_title_allocation'),
 'reversal rejects a null direction before selecting an allocation table'
);
