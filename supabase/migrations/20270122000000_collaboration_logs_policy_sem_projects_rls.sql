-- collaboration_access_logs: a policy de leitura juntava public.projects,
-- cuja RLS desde 20270117000000 só libera Platform Admin ou concessão.
-- Owner/admin do workspace RSBUILD sem concessão no projeto não enxerga a
-- linha do projeto, o EXISTS da policy falhava e ele lia 0 logs — contra a
-- regra "RSBUILD owners and admins read collaboration access logs".
--
-- Correção: predicado security definer em app_private, no mesmo padrão de
-- can_read/can_operate_rsbuild_project. A regra não muda: só owner/admin
-- do workspace RSBUILD (slug rsbuild) que gerencia o projeto lê os logs.
-- Idempotente.

create or replace function app_private.can_read_collaboration_access_logs(target_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (
    select 1
    from public.projects p
    join public.organization_memberships om
      on om.organization_id = p.managing_organization_id
    join public.organizations o
      on o.id = om.organization_id
    where p.id = target_project_id
      and o.slug = 'rsbuild'
      and om.user_id = (select auth.uid())
      and om.role in ('owner', 'admin')
  );
$function$;

revoke all on function app_private.can_read_collaboration_access_logs(uuid) from public, anon;
grant execute on function app_private.can_read_collaboration_access_logs(uuid) to authenticated;

comment on function app_private.can_read_collaboration_access_logs(uuid) is
  'Leitura de collaboration_access_logs: owner/admin do workspace RSBUILD que gerencia o projeto. Security definer para não depender da RLS de projects (Platform Admin ou concessão).';

drop policy if exists "RSBUILD owners and admins read collaboration access logs"
  on public.collaboration_access_logs;
create policy "RSBUILD owners and admins read collaboration access logs"
  on public.collaboration_access_logs for select to authenticated
  using (app_private.can_read_collaboration_access_logs(project_id));

grant select on public.collaboration_access_logs to authenticated;
revoke insert, update, delete on public.collaboration_access_logs from anon, authenticated;
