-- Operational intelligence registration flow.
-- JEV is registered first, then the selected LLM. Assignment and protected
-- connection storage are governance steps only: neither executes an
-- intelligence nor tests a credential.
begin;

alter table public.intelligence_registry
  drop constraint if exists intelligence_registry_provider_check;
alter table public.intelligence_registry
  add constraint intelligence_registry_provider_check
  check (provider in ('jev','groq','openai','anthropic','google','xai','local','custom','internal','mcp'));

alter table public.intelligence_connections
  drop constraint if exists intelligence_connections_provider_check;
alter table public.intelligence_connections
  add constraint intelligence_connections_provider_check
  check (provider in ('jev','groq','openai','anthropic','google','xai','local','custom','internal','mcp'));

alter table public.agent_integrations
  drop constraint if exists agent_integrations_provider_check;
alter table public.agent_integrations
  add constraint agent_integrations_provider_check
  check (provider in ('jev','groq','openai','anthropic','google','xai','custom_api','mcp'));

create or replace function private.create_intelligence_assignment(
  p_intelligence_id uuid,
  p_organization_id uuid,
  p_access_mode text,
  p_environments text[],
  p_expires_at timestamptz default null
) returns uuid
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_actor uuid := auth.uid();
  v_assignment_id uuid;
  v_audit_org uuid;
  v_organization_environment text;
  v_organization_slug text;
begin
  if v_actor is null or not public.is_platform_administrator() then
    raise exception 'platform_admin_required' using errcode = '42501';
  end if;
  if p_access_mode not in ('internal','beta','contractual')
     or coalesce(cardinality(p_environments),0) = 0
     or not (p_environments <@ array['qa','sandbox','production']::text[])
     or ('production' = any(p_environments) and p_access_mode <> 'contractual')
     or (p_expires_at is not null and p_expires_at <= now()) then
    raise exception 'invalid_assignment_policy' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.intelligence_registry
    where id = p_intelligence_id and status = 'registered'
  ) then
    raise exception 'registered_intelligence_required' using errcode = '23503';
  end if;
  select execution_environment, slug
    into v_organization_environment, v_organization_slug
  from public.organizations
  where id = p_organization_id;
  if not found then
    raise exception 'organization_not_found' using errcode = '23503';
  end if;
  -- A QA slug is authoritative even if a legacy row still carries the
  -- production default; production must never be approved into a QA tenant.
  v_organization_environment := case
    when right(v_organization_slug,3)='_qa' or v_organization_slug like 'rsbuild_qa_%' then 'qa'
    else coalesce(nullif(v_organization_environment, ''), 'production')
  end;
  if 'production'=any(p_environments)
     and ('qa'=any(p_environments) or 'sandbox'=any(p_environments)) then
    raise exception 'environment_organization_mismatch' using errcode = '22023';
  end if;
  if 'production'=any(p_environments)
     and v_organization_environment <> 'production' then
    raise exception 'production_organization_required' using errcode = '22023';
  end if;
  if ('qa'=any(p_environments) or 'sandbox'=any(p_environments))
     and v_organization_environment not in ('qa','sandbox') then
    raise exception 'qa_organization_required' using errcode = '22023';
  end if;

  insert into public.intelligence_assignments (
    intelligence_id, organization_id, status, access_mode, environments,
    expires_at, created_by, approved_by, approved_at, updated_by
  ) values (
    p_intelligence_id, p_organization_id, 'active', p_access_mode, p_environments,
    p_expires_at, v_actor, v_actor, now(), v_actor
  )
  on conflict (intelligence_id, organization_id) do update set
    status = 'active',
    access_mode = excluded.access_mode,
    environments = excluded.environments,
    expires_at = excluded.expires_at,
    approved_by = v_actor,
    approved_at = now(),
    updated_by = v_actor,
    updated_at = now()
  returning id into v_assignment_id;

  select id into v_audit_org from public.organizations where slug = 'rsbuild' limit 1;
  if v_audit_org is null then
    raise exception 'audit_organization_missing' using errcode = '23502';
  end if;
  insert into public.audit_events (
    organization_id, actor_id, event_type, entity_type, entity_id, metadata
  ) values (
    v_audit_org, v_actor, 'intelligence.assignment.approved',
    'intelligence_assignment', v_assignment_id::text,
    jsonb_build_object(
      'intelligenceId', p_intelligence_id,
      'organizationId', p_organization_id,
      'accessMode', p_access_mode,
      'environments', p_environments,
      'expiresAt', p_expires_at
    )
  );
  return v_assignment_id;
end;
$$;

create or replace function private.register_intelligence(
  p_name text, p_description text, p_type text, p_provider text,
  p_model text, p_source_uri text, p_runtime text, p_config jsonb,
  p_credential_encrypted text, p_credential_hint text
) returns uuid
language plpgsql security definer
set search_path = public, auth
as $$
declare
  v_actor uuid := auth.uid();
  v_id uuid;
  v_audit_org uuid;
begin
  if v_actor is null or not public.is_platform_administrator() then
    raise exception 'platform_admin_required' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_name,''))) < 2 or length(p_name) > 120
     or p_type not in ('agent','llm','decision_engine')
     or p_provider not in ('jev','groq','openai','anthropic','google','xai','local','custom','internal','mcp')
     or coalesce(p_config,'{}'::jsonb) = 'null'::jsonb
     or jsonb_typeof(coalesce(p_config,'{}'::jsonb)) <> 'object'
     or (p_source_uri is not null and p_source_uri !~ '^https://')
     or p_credential_encrypted is not null or p_credential_hint is not null then
    raise exception 'invalid_registry_payload' using errcode = '22023';
  end if;
  insert into public.intelligence_registry (
    name, description, intelligence_type, provider, model, source_uri,
    runtime, config, credential_encrypted, credential_hint, status,
    created_by, updated_by, updated_at
  ) values (
    trim(p_name), nullif(trim(coalesce(p_description,'')),''), p_type, p_provider,
    nullif(trim(coalesce(p_model,'')),''), p_source_uri,
    nullif(trim(coalesce(p_runtime,'')),''), coalesce(p_config,'{}'::jsonb),
    p_credential_encrypted, p_credential_hint, 'registered',
    v_actor, v_actor, now()
  ) returning id into v_id;

  select id into v_audit_org from public.organizations where slug='rsbuild' limit 1;
  if v_audit_org is null then raise exception 'audit_organization_missing' using errcode='23502'; end if;
  insert into public.audit_events(organization_id,actor_id,event_type,entity_type,entity_id,metadata)
  values(v_audit_org,v_actor,'intelligence.registered','intelligence_registry',v_id::text,
    jsonb_build_object('type',p_type,'provider',p_provider,'name',trim(p_name),'hasCredential',p_credential_encrypted is not null));
  return v_id;
end;
$$;

create or replace function private.save_agent_integration(
  p_agent_id uuid, p_organization_id uuid, p_provider text,
  p_display_name text, p_endpoint_url text, p_model text,
  p_credential_encrypted text, p_credential_hint text
) returns uuid
language plpgsql security definer
set search_path = public, auth
as $$
declare
  v_actor uuid := auth.uid();
  v_id uuid;
  v_audit_org uuid;
begin
  if v_actor is null or not public.is_platform_administrator() then
    raise exception 'platform_admin_required' using errcode='42501';
  end if;
  if p_provider not in ('jev','groq','openai','anthropic','google','xai','custom_api','mcp')
     or length(trim(coalesce(p_display_name,''))) < 2
     or length(p_display_name) > 100
     or p_credential_encrypted is null
     or length(p_credential_encrypted) < 16
     or p_endpoint_url is not null and p_endpoint_url !~ '^https://'
     or length(coalesce(p_model,'')) > 120 then
    raise exception 'invalid_integration_payload' using errcode='22023';
  end if;
  if not exists (
    select 1
    from public.agents a
    join public.agent_organization_grants g on g.agent_id=a.id
    join public.intelligence_registry ir on ir.legacy_agent_id=a.id and ir.status='registered'
    join public.intelligence_assignments ia on ia.intelligence_id=ir.id
      and ia.organization_id=p_organization_id
      and ia.status='active'
      and (ia.expires_at is null or ia.expires_at > now())
    join public.organizations o on o.id=ia.organization_id
      and (
        (
          ('qa'=any(ia.environments) or 'sandbox'=any(ia.environments))
          and case when right(o.slug,3)='_qa' or o.slug like 'rsbuild_qa_%' then 'qa' else coalesce(nullif(o.execution_environment,''), 'production') end in ('qa','sandbox')
        )
        or (
          'production'=any(ia.environments)
          and ia.access_mode='contractual'
          and case when right(o.slug,3)='_qa' or o.slug like 'rsbuild_qa_%' then 'qa' else coalesce(nullif(o.execution_environment,''), 'production') end='production'
        )
      )
    where a.id=p_agent_id and a.status='active'
  ) then
    raise exception 'active_intelligence_assignment_required' using errcode='42501';
  end if;

  insert into public.agent_integrations(
    agent_id,organization_id,provider,display_name,endpoint_url,model,
    credential_encrypted,credential_hint,status,last_error,created_by,updated_by,updated_at
  ) values (
    p_agent_id,p_organization_id,p_provider,trim(p_display_name),p_endpoint_url,
    nullif(trim(coalesce(p_model,'')),''),p_credential_encrypted,p_credential_hint,
    'configured',null,v_actor,v_actor,now()
  )
  on conflict(agent_id,organization_id,provider) do update set
    display_name=excluded.display_name,endpoint_url=excluded.endpoint_url,
    model=excluded.model,credential_encrypted=excluded.credential_encrypted,
    credential_hint=excluded.credential_hint,status='configured',last_error=null,
    updated_by=v_actor,updated_at=now()
  returning id into v_id;

  select id into v_audit_org from public.organizations where slug='rsbuild' limit 1;
  if v_audit_org is null then raise exception 'audit_organization_missing' using errcode='23502'; end if;
  insert into public.audit_events(organization_id,actor_id,event_type,entity_type,entity_id,metadata)
  values(v_audit_org,v_actor,'agent.integration.configured','agent_integration',v_id::text,
    jsonb_build_object('agentId',p_agent_id,'organizationId',p_organization_id,'provider',p_provider,'credentialHint',p_credential_hint));
  return v_id;
end;
$$;

create or replace function private.save_intelligence_connection(
  p_intelligence_id uuid,p_organization_id uuid,p_provider text,
  p_display_name text,p_endpoint_url text,p_model text,
  p_credential_encrypted text,p_credential_hint text
) returns uuid
language plpgsql security definer
set search_path = public,auth
as $$
declare
  v_actor uuid := auth.uid();
  v_id uuid;
  v_audit_org uuid;
begin
  if v_actor is null or not public.is_platform_administrator() then
    raise exception 'platform_admin_required' using errcode='42501';
  end if;
  if p_provider not in ('jev','groq','openai','anthropic','google','xai','local','custom','internal','mcp')
     or length(trim(coalesce(p_display_name,'')))<2 or length(p_display_name)>100
     or p_credential_encrypted is null or length(p_credential_encrypted)<16
     or (p_endpoint_url is not null and p_endpoint_url !~ '^https://')
     or length(coalesce(p_model,''))>160 then
    raise exception 'invalid_connection_payload' using errcode='22023';
  end if;
  if not exists (
    select 1 from public.intelligence_registry ir
    where ir.id=p_intelligence_id and ir.status='registered' and ir.provider=p_provider
  ) then
    raise exception 'connection_provider_mismatch' using errcode='22023';
  end if;
  if not exists (
    select 1 from public.intelligence_registry ir
    join public.intelligence_assignments ia on ia.intelligence_id=ir.id
    join public.organizations o on o.id=ia.organization_id
    where ir.id=p_intelligence_id and ir.status='registered'
      and ia.organization_id=p_organization_id and ia.status='active'
      and (ia.expires_at is null or ia.expires_at>now())
      and (
        (
          ('qa'=any(ia.environments) or 'sandbox'=any(ia.environments))
          and case when right(o.slug,3)='_qa' or o.slug like 'rsbuild_qa_%' then 'qa' else coalesce(nullif(o.execution_environment,''), 'production') end in ('qa','sandbox')
        )
        or (
          'production'=any(ia.environments)
          and ia.access_mode='contractual'
          and case when right(o.slug,3)='_qa' or o.slug like 'rsbuild_qa_%' then 'qa' else coalesce(nullif(o.execution_environment,''), 'production') end='production'
        )
      )
  ) then
    raise exception 'active_intelligence_assignment_required' using errcode='42501';
  end if;
  insert into public.intelligence_connections(
    intelligence_id,organization_id,provider,display_name,endpoint_url,model,
    credential_encrypted,credential_hint,status,last_error,created_by,updated_by,updated_at
  ) values (
    p_intelligence_id,p_organization_id,p_provider,trim(p_display_name),p_endpoint_url,
    nullif(trim(coalesce(p_model,'')),''),p_credential_encrypted,p_credential_hint,
    'configured',null,v_actor,v_actor,now()
  )
  on conflict(intelligence_id,organization_id,provider) do update set
    display_name=excluded.display_name,endpoint_url=excluded.endpoint_url,model=excluded.model,
    credential_encrypted=excluded.credential_encrypted,credential_hint=excluded.credential_hint,
    status='configured',last_error=null,updated_by=v_actor,updated_at=now()
  returning id into v_id;
  select id into v_audit_org from public.organizations where slug='rsbuild' limit 1;
  if v_audit_org is null then raise exception 'audit_organization_missing' using errcode='23502'; end if;
  insert into public.audit_events(organization_id,actor_id,event_type,entity_type,entity_id,metadata)
  values(v_audit_org,v_actor,'intelligence.connection.configured','intelligence_connection',v_id::text,
    jsonb_build_object('intelligenceId',p_intelligence_id,'organizationId',p_organization_id,
      'provider',p_provider,'credentialHint',p_credential_hint));
  return v_id;
end;
$$;

revoke all on function private.create_intelligence_assignment(uuid,uuid,text,text[],timestamptz) from public, anon;
revoke all on function private.register_intelligence(text,text,text,text,text,text,text,jsonb,text,text) from public,anon;
revoke all on function private.save_agent_integration(uuid,uuid,text,text,text,text,text,text) from public,anon;
revoke all on function private.save_intelligence_connection(uuid,uuid,text,text,text,text,text,text) from public,anon;
grant execute on function private.create_intelligence_assignment(uuid,uuid,text,text[],timestamptz) to authenticated;
grant execute on function private.register_intelligence(text,text,text,text,text,text,text,jsonb,text,text) to authenticated;
grant execute on function private.save_agent_integration(uuid,uuid,text,text,text,text,text,text) to authenticated;
grant execute on function private.save_intelligence_connection(uuid,uuid,text,text,text,text,text,text) to authenticated;

comment on column public.intelligence_assignments.environments is
  'Approved environment scope. Production requires a production organization and contractual access mode, and never mixes with qa/sandbox.';
comment on table public.intelligence_connections is
  'Tenant-scoped encrypted provider connections attached to canonical intelligence identities. Requires an active qa/sandbox assignment or a production contractual assignment; no execution capability.';

commit;
