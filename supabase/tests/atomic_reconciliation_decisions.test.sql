begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(4);

select ok(
  to_regprocedure('public.apply_reconciliation_decisions_trusted(uuid,uuid,jsonb)') is not null,
  'trusted atomic reconciliation RPC exists'
);

select ok(
  (select prosecdef and pg_get_userbyid(proowner) = 'postgres'
     from pg_proc
    where oid = 'public.apply_reconciliation_decisions_trusted(uuid,uuid,jsonb)'::regprocedure),
  'trusted reconciliation RPC runs with controlled postgres ownership'
);

select ok(
  has_function_privilege('service_role','public.apply_reconciliation_decisions_trusted(uuid,uuid,jsonb)','EXECUTE'),
  'service_role can invoke the trusted reconciliation RPC'
);

select ok(
  not has_function_privilege('authenticated','public.apply_reconciliation_decisions_trusted(uuid,uuid,jsonb)','EXECUTE')
  and not has_function_privilege('anon','public.apply_reconciliation_decisions_trusted(uuid,uuid,jsonb)','EXECUTE')
  and not exists (
    select 1
      from pg_proc p,
           lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
     where p.oid = 'public.apply_reconciliation_decisions_trusted(uuid,uuid,jsonb)'::regprocedure
       and acl.grantee = 0
       and acl.privilege_type = 'EXECUTE'
  ),
  'browser roles cannot invoke the privileged reconciliation RPC'
);

select * from finish();
rollback;
