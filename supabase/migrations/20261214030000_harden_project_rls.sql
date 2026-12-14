-- Until a curated client portal exists, project rows (including commercial
-- columns) are internal RSBUILD data. Do not expose full PostgREST rows to
-- client organization members or external project_memberships.
begin;

create or replace function public.can_read_rsbuild_project(target_project_id uuid)
returns boolean
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.projects p
    join public.organization_memberships m on m.organization_id = p.managing_organization_id
    join public.organizations o on o.id = m.organization_id
    where p.id = target_project_id
      and o.slug = 'rsbuild'
      and m.user_id = auth.uid()
  );
$$;

create or replace function public.can_operate_rsbuild_project(target_project_id uuid)
returns boolean
language sql stable security definer
set search_path = pg_catalog, public
as $operate$
  select exists (
    select 1
    from public.projects p
    join public.organization_memberships m on m.organization_id = p.managing_organization_id
    join public.organizations o on o.id = m.organization_id
    where p.id = target_project_id
      and o.slug = 'rsbuild'
      and m.user_id = auth.uid()
      and (
        m.role in ('owner', 'admin', 'operator')
        or exists (
          select 1 from public.project_memberships pm
          where pm.project_id = p.id
            and pm.user_id = auth.uid()
            and pm.access_level = 'contributor'
        )
      )
  );
$operate$;

revoke all on function public.can_read_rsbuild_project(uuid) from public;
revoke all on function public.can_operate_rsbuild_project(uuid) from public;
grant execute on function public.can_read_rsbuild_project(uuid) to authenticated;
grant execute on function public.can_operate_rsbuild_project(uuid) to authenticated;

-- Existing B2B grants are not usable until a curated client-facing projection
-- exists. Remove them and prevent authenticated clients from creating new ones.
delete from public.project_organization_access poa
using public.organizations managing_org
where poa.managing_organization_id = managing_org.id
  and managing_org.slug = 'rsbuild';

drop policy if exists "client organization members read project grants"
  on public.project_organization_access;
drop policy if exists "RSBUILD managers grant client organization project access"
  on public.project_organization_access;
drop policy if exists "RSBUILD managers revoke client organization project access"
  on public.project_organization_access;

create policy "RSBUILD members read project grants"
  on public.project_organization_access
  for select to authenticated
  using (
    exists (
      select 1
      from public.organization_memberships om
      join public.organizations o on o.id = om.organization_id
      where om.organization_id = project_organization_access.managing_organization_id
        and o.slug = 'rsbuild'
        and om.user_id = (select auth.uid())
    )
  );

revoke insert, update, delete on public.project_organization_access from authenticated;
grant select on public.project_organization_access to authenticated;

-- Access logs remain restricted to RSBUILD owners/admins. This policy is
-- recreated to make the invariant explicit after previous B2B policy changes.
drop policy if exists "Project members can read access logs" on public.collaboration_access_logs;
drop policy if exists "Internal members can read access logs" on public.collaboration_access_logs;
drop policy if exists "RSBUILD owners and admins read collaboration access logs" on public.collaboration_access_logs;
create policy "RSBUILD owners and admins read collaboration access logs"
  on public.collaboration_access_logs
  for select to authenticated
  using (
    exists (
      select 1
      from public.projects p
      join public.organization_memberships om on om.organization_id = p.managing_organization_id
      join public.organizations o on o.id = om.organization_id
      where p.id = collaboration_access_logs.project_id
        and o.slug = 'rsbuild'
        and om.user_id = (select auth.uid())
        and om.role in ('owner', 'admin')
    )
  );

grant select on public.collaboration_access_logs to authenticated;
revoke insert, update, delete on public.collaboration_access_logs from authenticated;

commit;
