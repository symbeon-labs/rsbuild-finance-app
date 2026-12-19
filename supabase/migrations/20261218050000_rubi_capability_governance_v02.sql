-- RUBI capability governance V0.2
-- Review in isolated Supabase before applying. No remote database is modified by this migration file.

-- Workspace environment is provisioned data, not inferred by runtime slug heuristics.
alter table public.organizations
  add column if not exists execution_environment text;

update public.organizations
set execution_environment = case
  when slug ~* '_qa(_|$)' then 'qa'
  else 'production'
end
where execution_environment is null;

alter table public.organizations
  alter column execution_environment set default 'production',
  alter column execution_environment set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.organizations'::regclass
      and conname = 'organizations_execution_environment_check'
  ) then
    alter table public.organizations
      add constraint organizations_execution_environment_check
      check (execution_environment in ('production', 'qa', 'sandbox'));
  end if;
end;
$$;

comment on column public.organizations.execution_environment is
  'Provisioned execution environment for workspace authorization: production, qa, or sandbox.';

-- Re-check the authoritative organization environment and require an explicit entitlement.
create or replace function public.rubi_assert_active_grant(
  p_organization_id uuid,
  p_capability text
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_environment text;
  v_status text;
  v_capabilities jsonb;
  v_expires timestamptz;
  v_access_mode text;
  v_environments text[];
begin
  select o.execution_environment into v_environment
  from public.organizations o
  where o.id = p_organization_id;

  if v_environment is null or v_environment not in ('production', 'qa', 'sandbox') then
    raise exception 'ambiente_nao_configurado' using errcode = '42501';
  end if;

  select g.status, g.capabilities, g.expires_at, g.access_mode, g.entitled_environments
    into v_status, v_capabilities, v_expires, v_access_mode, v_environments
  from public.agent_organization_grants g
  join public.agents a on a.id = g.agent_id
  where g.organization_id = p_organization_id
    and a.slug = 'rubi';

  if v_status is distinct from 'active' then
    raise exception 'sem_grant' using errcode = '42501';
  end if;
  if v_expires is not null and v_expires <= now() then
    raise exception 'grant_expirada' using errcode = '42501';
  end if;
  if not (coalesce(v_capabilities, '[]'::jsonb) @> jsonb_build_array(p_capability)) then
    raise exception 'sem_capacidade' using errcode = '42501';
  end if;
  if coalesce(cardinality(v_environments), 0) = 0 or not (v_environment = any(v_environments)) then
    raise exception 'ambiente_nao_habilitado' using errcode = '42501';
  end if;
  if v_environment = 'production' and v_access_mode is distinct from 'contractual' then
    raise exception 'producao_exige_contrato' using errcode = '42501';
  end if;
end;
$$;

-- Enforce the same gate for proposals created through the RPC, including direct RPC callers.
create or replace function public.rubi_validate_proposal_environment()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.rubi_assert_active_grant(new.organization_id, coalesce(new.capability, ''));
  return new;
end;
$$;

drop trigger if exists rubi_proposal_environment_guard on public.agent_action_proposals;
create trigger rubi_proposal_environment_guard
before insert on public.agent_action_proposals
for each row execute function public.rubi_validate_proposal_environment();

-- "approved" is distinct from "executed": no external effect has been applied or confirmed.
create or replace function public.rubi_preserve_approval_state()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.status = 'executed'
     and coalesce(new.execution_result->>'lifecycleState', '') = 'APPROVED'
     and coalesce((new.execution_result->>'operationApplied')::boolean, false) = false then
    new.status := 'approved';
  end if;
  return new;
end;
$$;

drop trigger if exists rubi_proposal_lifecycle_guard on public.agent_action_proposals;
create trigger rubi_proposal_lifecycle_guard
before update of status, execution_result on public.agent_action_proposals
for each row execute function public.rubi_preserve_approval_state();

-- Complete audit lifecycle. Membership remains mandatory and metadata stays bounded.
create or replace function public.record_rubi_tool_audit(
  p_organization_id uuid,
  p_event_type text,
  p_tool_name text,
  p_metadata jsonb
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
  v_agent uuid;
begin
  if v_actor is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if p_event_type not in (
    'rubi.tool.requested',
    'rubi.tool.proposed',
    'rubi.tool.confirmed',
    'rubi.tool.executed',
    'rubi.tool.rejected',
    'rubi.tool.failed'
  ) then
    raise exception 'evento_invalido' using errcode = '22023';
  end if;
  if octet_length(coalesce(p_metadata, '{}'::jsonb)::text) > 4000 then
    raise exception 'metadata_grande' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.organization_memberships m
    where m.organization_id = p_organization_id
      and m.user_id = v_actor
  ) then
    raise exception 'organization_access_denied' using errcode = '42501';
  end if;

  select id into v_agent from public.agents where slug = 'rubi';
  insert into public.audit_events (
    organization_id, actor_id, event_type, entity_type, entity_id, metadata, actor_kind, agent_id
  ) values (
    p_organization_id, v_actor, p_event_type, 'rubi_tool',
    left(coalesce(p_tool_name, 'rubi'), 120),
    coalesce(p_metadata, '{}'::jsonb), 'user', v_agent
  );
end;
$$;

revoke all on function public.rubi_validate_proposal_environment() from public, anon, authenticated;
revoke all on function public.rubi_preserve_approval_state() from public, anon, authenticated;
revoke all on function public.record_rubi_tool_audit(uuid, text, text, jsonb) from public, anon;
grant execute on function public.record_rubi_tool_audit(uuid, text, text, jsonb) to authenticated;
