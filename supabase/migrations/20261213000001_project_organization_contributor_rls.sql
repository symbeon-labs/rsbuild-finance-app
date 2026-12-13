-- RSBUILD OS: align organization-level contributor grants with the private project RLS predicate.
-- The public predicate remains SECURITY INVOKER; privileged lookup stays in app_private.

begin;

create or replace function app_private.can_operate_rsbuild_project(target_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    exists (
      select 1
      from public.projects p
      join public.organization_memberships m on m.organization_id = p.managing_organization_id
      join public.organizations o on o.id = m.organization_id
      where p.id = target_project_id
        and o.slug = 'rsbuild'
        and m.user_id = (select auth.uid())
        and m.role in ('owner', 'admin')
    )
    or exists (
      select 1
      from public.project_memberships pm
      where pm.project_id = target_project_id
        and pm.user_id = (select auth.uid())
        and pm.access_level = 'contributor'
    )
    or exists (
      select 1
      from public.project_organization_access pa
      join public.organization_memberships cm on cm.organization_id = pa.client_organization_id
      where pa.project_id = target_project_id
        and cm.user_id = (select auth.uid())
        and pa.access_level = 'contributor'
    );
$$;

revoke all on function app_private.can_operate_rsbuild_project(uuid) from public, anon;
grant execute on function app_private.can_operate_rsbuild_project(uuid) to authenticated;

create or replace function public.can_operate_rsbuild_project(target_project_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select app_private.can_operate_rsbuild_project(target_project_id);
$$;

revoke all on function public.can_operate_rsbuild_project(uuid) from public, anon;
grant execute on function public.can_operate_rsbuild_project(uuid) to authenticated;

commit;
