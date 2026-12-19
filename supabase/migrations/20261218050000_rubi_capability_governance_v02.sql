-- RUBI capability governance V0.2.
-- Review and apply only through the isolated Supabase migration pipeline.

alter table public.organizations
  add column if not exists execution_environment text;

-- One-time compatibility backfill for existing tenants. Runtime authorization
-- reads this provisioned column and never infers environment from the slug.
update public.organizations
set execution_environment = case
  when slug ~* '_qa(_|$)' then 'qa'
  else 'production'
end
where execution_environment is null;

alter table public.organizations
  alter column execution_environment set default 'production',
  alter column execution_environment set not null;

do $block$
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
$block$;

comment on column public.organizations.execution_environment is
  'Provisioned execution environment: production, qa, or sandbox.';

-- Authoritative server-side gate shared by proposal confirmation and application RPCs.
create or replace function public.rubi_assert_active_grant(
  p_organization_id uuid,
  p_capability text
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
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
  where g.organization_id = p_organization_id and a.slug = 'rubi';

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
$fn$;

-- Replaces the slug-based environment check in the original proposal RPC.
create or replace function public.create_rubi_action_proposal(
  p_organization_id uuid,
  p_tool_name text,
  p_capability text,
  p_title text,
  p_summary text,
  p_payload jsonb,
  p_preview jsonb,
  p_idempotency_key text,
  p_payload_hash text,
  p_input_fingerprint text,
  p_approval_roles text[],
  p_expires_at timestamptz
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_actor uuid := auth.uid();
  v_role text;
  v_environment text;
  v_agent uuid;
  v_status text;
  v_capabilities jsonb;
  v_expires timestamptz;
  v_access_mode text;
  v_environments text[];
  v_roles text[];
  v_existing public.agent_action_proposals%rowtype;
  v_id uuid;
begin
  if v_actor is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;

  select m.role::text into v_role
  from public.organization_memberships m
  where m.organization_id = p_organization_id and m.user_id = v_actor;
  if v_role is null or v_role not in ('owner', 'admin', 'operator') then
    raise exception 'insufficient_role' using errcode = '42501';
  end if;

  select o.execution_environment into v_environment
  from public.organizations o where o.id = p_organization_id;
  if v_environment is null or v_environment not in ('production', 'qa', 'sandbox') then
    raise exception 'ambiente_nao_configurado' using errcode = '42501';
  end if;

  select a.id into v_agent from public.agents a where a.slug = 'rubi';
  if v_agent is null then
    raise exception 'agente_ausente' using errcode = '42501';
  end if;

  select g.status, g.capabilities, g.expires_at, g.access_mode, g.entitled_environments
    into v_status, v_capabilities, v_expires, v_access_mode, v_environments
  from public.agent_organization_grants g
  where g.agent_id = v_agent and g.organization_id = p_organization_id;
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

  if p_capability = 'build_batch_settlement' then
    v_roles := array['owner', 'admin']::text[];
  else
    select coalesce(array_agg(role), '{}'::text[]) into v_roles
    from unnest(coalesce(p_approval_roles, '{}'::text[])) as role
    where role in ('owner', 'admin', 'operator');
  end if;
  if cardinality(v_roles) = 0 then
    raise exception 'insufficient_role' using errcode = '42501';
  end if;
  if p_payload_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'payload_hash_invalido' using errcode = '22023';
  end if;

  select * into v_existing
  from public.agent_action_proposals p
  where p.organization_id = p_organization_id
    and p.idempotency_key = p_idempotency_key
    and p.status = 'pending';
  if found then
    if v_existing.payload_hash is distinct from p_payload_hash
       or v_existing.input_fingerprint is distinct from p_input_fingerprint
       or v_existing.tool_name is distinct from p_tool_name then
      raise exception 'proposta_divergente' using errcode = '22023';
    end if;
    return v_existing.id;
  end if;

  begin
    insert into public.agent_action_proposals (
      agent_id, organization_id, action_type, title, summary, payload, status,
      tool_name, capability, approval_roles, idempotency_key, payload_hash,
      input_fingerprint, preview, expires_at, requested_by
    ) values (
      v_agent, p_organization_id, p_tool_name, p_title, p_summary, coalesce(p_payload, '{}'::jsonb), 'pending',
      p_tool_name, p_capability, v_roles, p_idempotency_key, p_payload_hash,
      p_input_fingerprint, coalesce(p_preview, '{}'::jsonb), p_expires_at, v_actor
    ) returning id into v_id;
  exception when unique_violation then
    select * into v_existing
    from public.agent_action_proposals p
    where p.organization_id = p_organization_id
      and p.idempotency_key = p_idempotency_key
      and p.status = 'pending';
    if not found
       or v_existing.payload_hash is distinct from p_payload_hash
       or v_existing.input_fingerprint is distinct from p_input_fingerprint
       or v_existing.tool_name is distinct from p_tool_name then
      raise exception 'proposta_divergente' using errcode = '22023';
    end if;
    return v_existing.id;
  end;

  insert into public.audit_events (
    organization_id, actor_id, event_type, entity_type, entity_id, metadata, actor_kind, agent_id
  ) values (
    p_organization_id, v_actor, 'rubi.tool.proposed', 'rubi_tool', p_tool_name,
    jsonb_build_object('proposalId', v_id, 'capability', p_capability), 'user', v_agent
  );
  return v_id;
end;
$fn$;

-- Enforce the environment gate for direct proposal RPC callers as well.
create or replace function public.rubi_validate_proposal_environment()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_rubi_agent_id uuid;
begin
  select id into v_rubi_agent_id
  from public.agents
  where slug = 'rubi';

  -- This guard applies only to Rubi-owned proposals. Other agents retain
  -- their own authorization contracts and must not require a Rubi grant.
  if v_rubi_agent_id is null or new.agent_id is distinct from v_rubi_agent_id then
    return new;
  end if;

  perform public.rubi_assert_active_grant(new.organization_id, coalesce(new.capability, ''));
  return new;
end;
$fn$;

drop trigger if exists rubi_proposal_environment_guard on public.agent_action_proposals;
create trigger rubi_proposal_environment_guard
before insert on public.agent_action_proposals
for each row execute function public.rubi_validate_proposal_environment();

-- An approval-only proposal must not be persisted as an executed business operation.
create or replace function public.rubi_preserve_approval_state()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $fn$
begin
  if new.status = 'executed'
     and coalesce(new.execution_result->>'lifecycleState', '') = 'APPROVED'
     and coalesce((new.execution_result->>'operationApplied')::boolean, false) = false then
    new.status := 'approved';
  end if;
  return new;
end;
$fn$;

drop trigger if exists rubi_proposal_lifecycle_guard on public.agent_action_proposals;
create trigger rubi_proposal_lifecycle_guard
before update of status, execution_result on public.agent_action_proposals
for each row execute function public.rubi_preserve_approval_state();

-- Generic confirmation is approval only. Actual application has its own trusted RPC.
create or replace function public.complete_rubi_action_proposal(
  p_proposal_id uuid,
  p_decision text,
  p_expected_fingerprint text,
  p_expected_payload_hash text,
  p_result jsonb
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_actor uuid := auth.uid();
  v_row public.agent_action_proposals%rowtype;
  v_role text;
begin
  if v_actor is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if p_decision not in ('confirm', 'decline') then
    raise exception 'decisao_invalida' using errcode = '22023';
  end if;

  select * into v_row
  from public.agent_action_proposals
  where id = p_proposal_id
  for update;
  if not found then
    raise exception 'proposta_inexistente' using errcode = 'P0002';
  end if;

  select m.role::text into v_role
  from public.organization_memberships m
  where m.organization_id = v_row.organization_id and m.user_id = v_actor;
  if v_role is null and not public.is_platform_administrator() then
    raise exception 'organization_access_denied' using errcode = '42501';
  end if;
  if v_row.capability = 'build_batch_settlement' and v_role = 'operator' then
    raise exception 'insufficient_role' using errcode = '42501';
  end if;

  if p_decision = 'confirm' and v_row.status in ('approved', 'executed') then
    return jsonb_build_object('status', v_row.status, 'idempotent', true);
  end if;
  if v_row.status <> 'pending' then
    raise exception 'proposta_encerrada' using errcode = '22023';
  end if;
  if v_row.expires_at is not null and v_row.expires_at <= now() then
    raise exception 'proposta_expirada' using errcode = '22023';
  end if;
  if v_role is not null
     and not (v_role = any(coalesce(v_row.approval_roles, '{}'::text[])))
     and not public.is_platform_administrator() then
    raise exception 'insufficient_role' using errcode = '42501';
  end if;

  if p_decision = 'decline' then
    update public.agent_action_proposals
      set status = 'rejected',
          decided_by = v_actor,
          decided_at = now(),
          decision_reason = 'recusada',
          updated_at = now()
      where id = v_row.id;

    -- Persist decision and evidence atomically. An audit failure rolls back
    -- the status change together with this transaction.
    insert into public.audit_events (
      organization_id, actor_id, event_type, entity_type, entity_id,
      metadata, actor_kind, agent_id
    ) values (
      v_row.organization_id, v_actor, 'rubi.tool.rejected', 'rubi_tool',
      coalesce(v_row.tool_name, v_row.action_type),
      jsonb_build_object('proposalId', v_row.id, 'decision', 'decline'),
      'user', v_row.agent_id
    );

    return jsonb_build_object('status', 'rejected', 'idempotent', false);
  end if;

  if p_expected_fingerprint is distinct from v_row.input_fingerprint
     or p_expected_payload_hash is distinct from v_row.payload_hash then
    raise exception 'fingerprint_mismatch' using errcode = '22023';
  end if;

  perform public.rubi_assert_active_grant(v_row.organization_id, coalesce(v_row.capability, ''));

  update public.agent_action_proposals
    set status = 'approved',
        execution_result = coalesce(p_result, '{}'::jsonb)
          || jsonb_build_object('lifecycleState', 'APPROVED', 'operationApplied', false),
        decided_by = v_actor,
        decided_at = now(),
        updated_at = now()
    where id = v_row.id;

  insert into public.audit_events (
    organization_id, actor_id, event_type, entity_type, entity_id, metadata, actor_kind, agent_id
  ) values (
    v_row.organization_id, v_actor, 'rubi.tool.approved', 'rubi_tool', coalesce(v_row.tool_name, v_row.action_type),
    jsonb_build_object('proposalId', v_row.id, 'operationApplied', false), 'user', v_row.agent_id
  );

  return jsonb_build_object('status', 'approved', 'idempotent', false);
end;
$fn$;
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
as $fn$
declare
  v_actor uuid := auth.uid();
  v_agent uuid;
begin
  if v_actor is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if p_event_type is null or p_event_type not in (
    'rubi.tool.requested',
    'rubi.tool.confirmed',
    'rubi.tool.read',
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
    where m.organization_id = p_organization_id and m.user_id = v_actor
  ) then
    raise exception 'organization_access_denied' using errcode = '42501';
  end if;

  select id into v_agent from public.agents where slug = 'rubi';
  insert into public.audit_events (
    organization_id, actor_id, event_type, entity_type, entity_id, metadata, actor_kind, agent_id
  ) values (
    p_organization_id, v_actor, p_event_type, 'rubi_tool',
    left(coalesce(p_tool_name, 'rubi'), 120), coalesce(p_metadata, '{}'::jsonb), 'user', v_agent
  );
end;
$fn$;

-- The original completion RPC emits a generic executed event. Re-label it when the
-- proposal row was converted to approved by the lifecycle trigger above.
create or replace function public.rubi_normalize_approval_audit_event()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $fn$
declare
  v_proposal_id uuid;
begin
  if new.entity_type = 'rubi_tool' and new.event_type = 'rubi.tool.executed' then
    begin
      v_proposal_id := (new.metadata->>'proposalId')::uuid;
    exception when invalid_text_representation then
      return new;
    end;
    if exists (
      select 1 from public.agent_action_proposals p
      where p.id = v_proposal_id
        and p.status = 'approved'
        and coalesce(p.execution_result->>'lifecycleState', '') = 'APPROVED'
    ) then
      new.event_type := 'rubi.tool.approved';
      new.metadata := coalesce(new.metadata, '{}'::jsonb)
        || jsonb_build_object('lifecycleState', 'APPROVED', 'operationApplied', false);
    end if;
  end if;
  return new;
end;
$fn$;

drop trigger if exists rubi_audit_approval_semantics on public.audit_events;
create trigger rubi_audit_approval_semantics
before insert on public.audit_events
for each row execute function public.rubi_normalize_approval_audit_event();

revoke all on function public.rubi_assert_active_grant(uuid, text) from public, anon, authenticated;
revoke all on function public.rubi_validate_proposal_environment() from public, anon, authenticated;
revoke all on function public.rubi_preserve_approval_state() from public, anon, authenticated;
revoke all on function public.rubi_normalize_approval_audit_event() from public, anon, authenticated;
revoke all on function public.record_rubi_tool_audit(uuid, text, text, jsonb) from public, anon;
grant execute on function public.create_rubi_action_proposal(uuid, text, text, text, text, jsonb, jsonb, text, text, text, text[], timestamptz) to authenticated;
grant execute on function public.record_rubi_tool_audit(uuid, text, text, jsonb) to authenticated;
