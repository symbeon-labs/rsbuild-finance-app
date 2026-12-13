-- RSBUILD OS: align organization-level project grants with viewer/contributor semantics.
-- A contributor grant to a client organization must authorize its members to operate
-- only the project explicitly shared with that organization.

begin;

create or replace function public.can_operate_rsbuild_project(target_project_id uuid)
returns boolean
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select
    exists (
      select 1
      from public.projects p
      join public.organization_memberships m on m.organization_id=p.managing_organization_id
      join public.organizations o on o.id=m.organization_id
      where p.id=target_project_id and o.slug='rsbuild'
        and m.user_id=auth.uid() and m.role in ('owner','admin')
    )
    or exists (
      select 1 from public.project_memberships pm
      where pm.project_id=target_project_id and pm.user_id=auth.uid()
        and pm.access_level='contributor'
    )
    or exists (
      select 1
      from public.project_organization_access pa
      join public.organization_memberships cm on cm.organization_id=pa.client_organization_id
      where pa.project_id=target_project_id
        and cm.user_id=auth.uid()
        and pa.access_level='contributor'
    );
$$;

revoke all on function public.can_operate_rsbuild_project(uuid) from public;
grant execute on function public.can_operate_rsbuild_project(uuid) to authenticated;

commit;
