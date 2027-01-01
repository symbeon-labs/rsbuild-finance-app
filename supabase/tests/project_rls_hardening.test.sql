begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(7);

select ok(
 (select pg_get_functiondef(p.oid) like '%platform_administrators%'
         and pg_get_functiondef(p.oid) like '%project_memberships%'
         and pg_get_functiondef(p.oid) like '%project_organization_access%'
         and pg_get_functiondef(p.oid) not like '%owner%'
         and pg_get_functiondef(p.oid) not like '%' || chr(39) || 'admin' || chr(39) || '%'
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='app_private' and p.proname='can_read_rsbuild_project'),
 'project row reads require Platform Admin or a viewer/contributor or organization grant; workspace owner/admin alone is insufficient'
);

select ok(
 (select pg_get_functiondef(p.oid) like '%platform_administrators%'
         and pg_get_functiondef(p.oid) like '%contributor%'
         and pg_get_functiondef(p.oid) not like '%owner%'
         and pg_get_functiondef(p.oid) not like '%' || chr(39) || 'admin' || chr(39) || '%'
         and pg_get_functiondef(p.oid) not like '%viewer%'
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='app_private' and p.proname='can_operate_rsbuild_project'),
 'project mutations require Platform Admin or explicit contributor assignment; workspace owner/admin or viewer alone is insufficient'
);

select ok(
 (select pg_get_functiondef(p.oid) like '%app_private.can_read_rsbuild_project%'
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='can_read_rsbuild_project')
 and (select pg_get_functiondef(p.oid) like '%app_private.can_operate_rsbuild_project%'
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='can_operate_rsbuild_project'),
 'public project predicates delegate to app_private'
);

select ok(
 exists (select 1 from pg_policies where schemaname='public' and tablename='project_organization_access'
         and policyname='project readers read organization grants' and cmd='SELECT'),
 'organization grant table is readable only by project readers'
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
