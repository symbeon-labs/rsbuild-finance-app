begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(6);

select ok(
 (select pg_get_functiondef(p.oid) not like '%project_organization_access%'
         and pg_get_functiondef(p.oid) not like '%project_memberships%'
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='can_read_rsbuild_project'),
 'project row reads require RSBUILD organization membership only'
);

select ok(
 (select pg_get_functiondef(p.oid) like '%owner%'
         and pg_get_functiondef(p.oid) like '%admin%'
         and pg_get_functiondef(p.oid) not like '%operator%'
         and pg_get_functiondef(p.oid) like '%project_memberships%'
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='can_operate_rsbuild_project'),
 'project mutations require RSBUILD owner/admin or explicit contributor assignment; operator alone is insufficient'
);

select ok(
 exists (select 1 from pg_policies where schemaname='public' and tablename='project_organization_access'
         and policyname='RSBUILD members read project grants' and cmd='SELECT'),
 'grant table has internal-only read policy'
);
select ok(
 exists (select 1 from pg_policies where schemaname='public' and tablename='collaboration_access_logs'
         and policyname='RSBUILD owners and admins read collaboration access logs' and cmd='SELECT'),
 'access logs are restricted to RSBUILD owners/admins'
);

select ok(
 not has_table_privilege('authenticated','public.project_organization_access','INSERT')
 and not has_table_privilege('authenticated','public.project_organization_access','UPDATE')
 and not has_table_privilege('authenticated','public.project_organization_access','DELETE'),
 'authenticated users cannot create, alter or revoke client project grants directly'
);

select ok(
 not has_table_privilege('authenticated','public.collaboration_access_logs','INSERT')
 and not has_table_privilege('authenticated','public.collaboration_access_logs','UPDATE')
 and not has_table_privilege('authenticated','public.collaboration_access_logs','DELETE'),
 'authenticated users cannot forge or mutate access audit logs'
);

select * from finish();
rollback;
