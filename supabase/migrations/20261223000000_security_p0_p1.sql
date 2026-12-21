-- Segurança P0/P1 (auditoria 2026-12-20): views cross-tenant, escrita direta
-- financeira, drift de projetos, default privileges e trilha de auditoria.
begin;

-- Views: respeitar RLS de quem consulta e sem escrita direta.
alter view public.all_client_feedback set (security_invoker = true);
alter view public.feedback_analytics set (security_invoker = true);
alter view public.user_suggestion_stats set (security_invoker = true);
alter view public.pet_notification_summary set (security_invoker = true);
revoke insert, update, delete on public.all_client_feedback from anon, authenticated;
revoke insert, update, delete on public.feedback_analytics from anon, authenticated;
revoke insert, update, delete on public.user_suggestion_stats from anon, authenticated;
revoke insert, update, delete on public.pet_notification_summary from anon, authenticated;

-- Função/sequência nova não nasce executável por anon/public.
alter default privileges in schema public revoke execute on functions from public, anon;
alter default privileges in schema public revoke all on sequences from public, anon;

-- Escrita financeira só pela fronteira trusted (RPC service_role).
drop policy if exists "operators manage receivable titles" on public.receivable_titles;
create policy "operators update receivable titles"
  on public.receivable_titles for update to authenticated
  using (exists (select 1 from public.organization_memberships m
    where m.organization_id = receivable_titles.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner','admin','operator')))
  with check (exists (select 1 from public.organization_memberships m
    where m.organization_id = receivable_titles.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner','admin','operator')));
revoke insert, delete on public.receivable_titles from anon, authenticated;

drop policy if exists "operators insert payable titles" on public.payable_titles;
revoke insert, update, delete on public.payable_titles from anon, authenticated;

drop policy if exists "executives insert settlements" on public.settlements;
drop policy if exists "executives update settlements" on public.settlements;
revoke insert, update, delete on public.settlements from anon, authenticated;

drop policy if exists "operators append reconciliation decisions" on public.reconciliation_decisions;
revoke insert, update, delete on public.reconciliation_decisions from anon, authenticated;

-- Trilha de auditoria: leitura só owner/admin do tenant; append-only.
drop policy if exists "members read audit events" on public.audit_events;
create policy "owners and admins read audit events"
  on public.audit_events for select to authenticated
  using (exists (select 1 from public.organization_memberships m
    where m.organization_id = audit_events.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner','admin')));
revoke insert, update, delete on public.audit_events from anon, authenticated;

create or replace function public.forbid_audit_event_mutation()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  raise exception 'audit_events_append_only';
end;
$$;
revoke all on function public.forbid_audit_event_mutation() from public, anon, authenticated;
drop trigger if exists audit_events_append_only on public.audit_events;
create trigger audit_events_append_only
  before update or delete on public.audit_events
  for each row execute function public.forbid_audit_event_mutation();

-- Drift: reaplica o hardening de projetos (20261214030000) que constava
-- aplicado mas não estava vivo no banco.
create or replace function public.can_read_rsbuild_project(target_project_id uuid)
returns boolean language sql stable security definer
set search_path = pg_catalog, public as $$
  select exists (
    select 1 from public.projects p
    join public.organization_memberships m on m.organization_id = p.managing_organization_id
    join public.organizations o on o.id = m.organization_id
    where p.id = target_project_id and o.slug = 'rsbuild' and m.user_id = auth.uid()
  );
$$;
revoke all on function public.can_read_rsbuild_project(uuid) from public, anon;
grant execute on function public.can_read_rsbuild_project(uuid) to authenticated;

delete from public.project_organization_access poa
using public.organizations managing_org
where poa.managing_organization_id = managing_org.id and managing_org.slug = 'rsbuild';
drop policy if exists "client organization members read project grants" on public.project_organization_access;
drop policy if exists "RSBUILD managers grant client organization project access" on public.project_organization_access;
drop policy if exists "RSBUILD managers revoke client organization project access" on public.project_organization_access;
drop policy if exists "RSBUILD members read project grants" on public.project_organization_access;
create policy "RSBUILD members read project grants"
  on public.project_organization_access for select to authenticated
  using (exists (select 1 from public.organization_memberships om
    join public.organizations o on o.id = om.organization_id
    where om.organization_id = project_organization_access.managing_organization_id
      and o.slug = 'rsbuild' and om.user_id = (select auth.uid())));
revoke insert, update, delete on public.project_organization_access from anon, authenticated;
grant select on public.project_organization_access to authenticated;

drop policy if exists "Project members can read access logs" on public.collaboration_access_logs;
drop policy if exists "Internal members can read access logs" on public.collaboration_access_logs;
drop policy if exists "RSBUILD owners and admins read collaboration access logs" on public.collaboration_access_logs;
create policy "RSBUILD owners and admins read collaboration access logs"
  on public.collaboration_access_logs for select to authenticated
  using (exists (select 1 from public.projects p
    join public.organization_memberships om on om.organization_id = p.managing_organization_id
    join public.organizations o on o.id = om.organization_id
    where p.id = collaboration_access_logs.project_id
      and o.slug = 'rsbuild' and om.user_id = (select auth.uid())
      and om.role in ('owner','admin')));
grant select on public.collaboration_access_logs to authenticated;
revoke insert, update, delete on public.collaboration_access_logs from anon, authenticated;

-- Title import RPC becomes the trusted boundary: it already checks
-- membership/role internally, so direct table INSERT can stay revoked.
alter function public.import_financial_titles(uuid, jsonb) security definer;
revoke all on function public.import_financial_titles(uuid, jsonb) from public, anon;
grant execute on function public.import_financial_titles(uuid, jsonb) to authenticated;

commit;
