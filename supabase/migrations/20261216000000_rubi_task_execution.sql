-- Rubi task execution. NOT APPLIED by this change.
-- Registers the agent slug "rubi" and the HITL/audit RPCs.
-- Does not grant any organization. Execution stays off until a grant is inserted.
-- The rs-guardiao seed is left in place; cleanup is a separate change.

alter table public.agent_action_proposals
  add column if not exists idempotency_key text,
  add column if not exists payload_hash text,
  add column if not exists expires_at timestamptz,
  add column if not exists requested_by uuid references auth.users(id),
  add column if not exists input_fingerprint text,
  add column if not exists preview jsonb not null default '{}'::jsonb,
  add column if not exists execution_result jsonb,
  add column if not exists tool_name text,
  add column if not exists capability text,
  add column if not exists approval_roles text[] not null default '{}'::text[];

create unique index if not exists agent_action_proposals_idempotency_uidx
  on public.agent_action_proposals (organization_id, idempotency_key)
  where idempotency_key is not null and status = 'pending';

alter table public.agent_organization_grants
  add column if not exists daily_token_budget integer;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.agent_organization_grants'::regclass
      and conname = 'agent_grants_daily_token_budget_check'
  ) then
    alter table public.agent_organization_grants
      add constraint agent_grants_daily_token_budget_check
      check (daily_token_budget is null or (daily_token_budget >= 0 and daily_token_budget <= 2000000));
  end if;
end;
$$;

-- The global agent registry stays invisible to tenant members.
-- The session reads only the Rubi grant through read_rubi_organization_grant.

revoke insert on public.agent_action_proposals from anon, authenticated;

insert into public.agents (slug, display_name, description, kind, status, version, capabilities, protocol)
values (
  'rubi',
  'Rubi',
  'Assistente operacional da RSBUILD. Lê dados da organização da sessão e só grava depois de confirmação humana.',
  'cognitive',
  'active',
  '1.0.0',
  '["generate_executive_memo","listar_lancamentos_sem_classificacao","sugerir_classificacao_lancamentos","checar_importacao_ofx","reconcile_bank_statement","build_batch_settlement","evaluate_protest_risk","gerar_lista_cobranca_documentos","parse_whatsapp_order","compute_fleet_cubage","audit_sefaz_nfe_key","ler_acessos_auditoria"]'::jsonb,
  'internal'
)
on conflict (slug) do update set
  display_name = excluded.display_name,
  description = excluded.description,
  capabilities = excluded.capabilities,
  version = excluded.version,
  protocol = excluded.protocol;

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
as $$
declare
  v_actor uuid := auth.uid();
  v_role text;
  v_slug text;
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

  select m.role::text, o.slug
    into v_role, v_slug
  from public.organization_memberships m
  join public.organizations o on o.id = m.organization_id
  where m.organization_id = p_organization_id
    and m.user_id = v_actor;

  if v_role is null or v_role not in ('owner', 'admin', 'operator') then
    raise exception 'insufficient_role' using errcode = '42501';
  end if;

  select a.id into v_agent from public.agents a where a.slug = 'rubi';
  if v_agent is null then
    raise exception 'agente_ausente' using errcode = '42501';
  end if;

  select g.status, g.capabilities, g.expires_at, g.access_mode, g.entitled_environments
    into v_status, v_capabilities, v_expires, v_access_mode, v_environments
  from public.agent_organization_grants g
  where g.agent_id = v_agent
    and g.organization_id = p_organization_id;

  if v_status is distinct from 'active' then
    raise exception 'sem_grant' using errcode = '42501';
  end if;
  if v_expires is not null and v_expires <= now() then
    raise exception 'grant_expirada' using errcode = '42501';
  end if;
  if not (coalesce(v_capabilities, '[]'::jsonb) @> jsonb_build_array(p_capability)) then
    raise exception 'sem_capacidade' using errcode = '42501';
  end if;

  if coalesce(cardinality(v_environments), 0) > 0 then
    v_environment := case when v_slug ~* '_qa(_|$)' then 'qa' else 'production' end;
    if not (v_environment = any(v_environments)) then
      raise exception 'ambiente_nao_habilitado' using errcode = '42501';
    end if;
    if v_environment = 'production' and v_access_mode is distinct from 'contractual' then
      raise exception 'producao_exige_contrato' using errcode = '42501';
    end if;
  end if;

  if p_capability = 'build_batch_settlement' then
    v_roles := array['owner', 'admin']::text[];
  else
    select coalesce(array_agg(role), '{}'::text[])
      into v_roles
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
    )
    returning id into v_id;
  exception
    when unique_violation then
      select * into v_existing
      from public.agent_action_proposals p
      where p.organization_id = p_organization_id
        and p.idempotency_key = p_idempotency_key
        and p.status = 'pending';
      if v_existing.payload_hash is distinct from p_payload_hash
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
    jsonb_build_object('proposalId', v_id, 'capability', p_capability),
    'user', v_agent
  );

  return v_id;
end;
$$;

create or replace function public.rubi_assert_active_grant(
  p_organization_id uuid,
  p_capability text
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_slug text;
  v_status text;
  v_capabilities jsonb;
  v_expires timestamptz;
  v_access_mode text;
  v_environments text[];
  v_environment text;
begin
  select o.slug into v_slug
  from public.organizations o
  where o.id = p_organization_id;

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

  if coalesce(cardinality(v_environments), 0) > 0 then
    v_environment := case when coalesce(v_slug, '') ~* '_qa(_|$)' then 'qa' else 'production' end;
    if not (v_environment = any(v_environments)) then
      raise exception 'ambiente_nao_habilitado' using errcode = '42501';
    end if;
    if v_environment = 'production' and v_access_mode is distinct from 'contractual' then
      raise exception 'producao_exige_contrato' using errcode = '42501';
    end if;
  end if;
end;
$$;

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
as $$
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
  where m.organization_id = v_row.organization_id
    and m.user_id = v_actor;

  if v_role is null and not public.is_platform_administrator() then
    raise exception 'organization_access_denied' using errcode = '42501';
  end if;
  if v_row.capability = 'build_batch_settlement' and v_role = 'operator' then
    raise exception 'insufficient_role' using errcode = '42501';
  end if;
  if p_decision = 'confirm' and v_row.status = 'executed' then
    return jsonb_build_object('status', 'executed', 'idempotent', true);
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
    return jsonb_build_object('status', 'rejected', 'idempotent', false);
  end if;

  if p_expected_fingerprint is distinct from v_row.input_fingerprint
     or p_expected_payload_hash is distinct from v_row.payload_hash then
    raise exception 'fingerprint_mismatch' using errcode = '22023';
  end if;

  perform public.rubi_assert_active_grant(v_row.organization_id, coalesce(v_row.capability, ''));

  update public.agent_action_proposals
    set status = 'executed',
        executed_at = now(),
        execution_result = coalesce(p_result, '{}'::jsonb),
        decided_by = v_actor,
        decided_at = now(),
        updated_at = now()
    where id = v_row.id;

  insert into public.audit_events (
    organization_id, actor_id, event_type, entity_type, entity_id, metadata, actor_kind, agent_id
  ) values (
    v_row.organization_id, v_actor, 'rubi.tool.executed', 'rubi_tool', coalesce(v_row.tool_name, v_row.action_type),
    jsonb_build_object('proposalId', v_row.id),
    'user', v_row.agent_id
  );

  return jsonb_build_object('status', 'executed', 'idempotent', false);
end;
$$;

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
    p_organization_id,
    v_actor,
    p_event_type,
    'rubi_tool',
    left(coalesce(p_tool_name, 'rubi'), 120),
    coalesce(p_metadata, '{}'::jsonb),
    'user',
    v_agent
  );
end;
$$;

create or replace function public.record_rubi_llm_usage(
  p_organization_id uuid,
  p_tokens integer
) returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
  v_role text;
  v_agent uuid;
  v_status text;
  v_expires timestamptz;
begin
  if v_actor is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if p_tokens is null or p_tokens < 1 or p_tokens > 8192 then
    raise exception 'tokens_invalidos' using errcode = '22023';
  end if;

  select m.role::text into v_role
  from public.organization_memberships m
  where m.organization_id = p_organization_id
    and m.user_id = v_actor;
  if v_role is null then
    raise exception 'insufficient_role' using errcode = '42501';
  end if;

  select g.status, g.expires_at into v_status, v_expires
  from public.agent_organization_grants g
  join public.agents a on a.id = g.agent_id
  where g.organization_id = p_organization_id
    and a.slug = 'rubi';
  if v_status is distinct from 'active' or (v_expires is not null and v_expires <= now()) then
    raise exception 'sem_grant' using errcode = '42501';
  end if;

  select id into v_agent from public.agents where slug = 'rubi';
  insert into public.audit_events (
    organization_id, actor_id, event_type, entity_type, entity_id, metadata, actor_kind, agent_id
  ) values (
    p_organization_id,
    v_actor,
    'rubi.llm.usage',
    'rubi_tool',
    'llm',
    jsonb_build_object('tokens', p_tokens),
    'user',
    v_agent
  );
end;
$$;

create or replace function public.read_rubi_organization_grant(p_organization_id uuid)
returns table (
  status text,
  capabilities jsonb,
  expires_at timestamptz,
  access_mode text,
  entitled_environments text[],
  daily_token_budget integer
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.organization_memberships m
    where m.organization_id = p_organization_id
      and m.user_id = v_actor
  ) then
    raise exception 'organization_access_denied' using errcode = '42501';
  end if;

  return query
  select g.status, g.capabilities, g.expires_at, g.access_mode, g.entitled_environments, g.daily_token_budget
  from public.agent_organization_grants g
  join public.agents a on a.id = g.agent_id
  where g.organization_id = p_organization_id
    and a.slug = 'rubi';
end;
$$;

create or replace function public.rubi_tokens_used_today(p_organization_id uuid)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
  v_total integer;
begin
  if v_actor is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.organization_memberships m
    where m.organization_id = p_organization_id
      and m.user_id = v_actor
  ) then
    raise exception 'organization_access_denied' using errcode = '42501';
  end if;

  select coalesce(sum((metadata->>'tokens')::integer), 0)::integer
    into v_total
  from public.audit_events
  where organization_id = p_organization_id
    and event_type = 'rubi.llm.usage'
    and occurred_at >= (date_trunc('day', (now() at time zone 'utc'))) at time zone 'utc'
    and coalesce(metadata->>'tokens', '') ~ '^[0-9]+$'
    and (metadata->>'tokens')::integer between 1 and 8192;
  return v_total;
end;
$$;

create or replace function public.apply_rubi_classification_proposal(
  p_proposal_id uuid,
  p_expected_fingerprint text,
  p_expected_payload_hash text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
  v_row public.agent_action_proposals%rowtype;
  v_role text;
  v_item record;
  v_items jsonb;
  v_applied integer := 0;
begin
  if v_actor is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;

  select * into v_row
  from public.agent_action_proposals
  where id = p_proposal_id
  for update;
  if v_row.id is null then
    raise exception 'proposta_inexistente' using errcode = '42501';
  end if;

  select m.role::text into v_role
  from public.organization_memberships m
  where m.organization_id = v_row.organization_id
    and m.user_id = v_actor;
  if v_role is null or v_role not in ('owner', 'admin', 'operator') then
    raise exception 'insufficient_role' using errcode = '42501';
  end if;
  if v_row.tool_name is distinct from 'sugerir_classificacao_lancamentos' then
    raise exception 'ferramenta_incorreta' using errcode = '22023';
  end if;
  if v_row.input_fingerprint is distinct from p_expected_fingerprint
     or v_row.payload_hash is distinct from p_expected_payload_hash then
    raise exception 'fingerprint_mismatch' using errcode = '22023';
  end if;
  if v_row.status = 'executed' then
    return jsonb_build_object('status', 'executed', 'idempotent', true, 'summary', 'Proposta já executada.');
  end if;
  if v_row.status is distinct from 'pending' then
    raise exception 'proposta_indisponivel' using errcode = '22023';
  end if;
  if v_row.expires_at is not null and v_row.expires_at <= now() then
    raise exception 'proposta_expirada' using errcode = '22023';
  end if;

  perform public.rubi_assert_active_grant(v_row.organization_id, coalesce(v_row.capability, ''));

  v_items := coalesce(v_row.payload #> '{payload,items}', v_row.payload->'items', '[]'::jsonb);
  if jsonb_typeof(v_items) is distinct from 'array' then
    v_items := '[]'::jsonb;
  end if;

  for v_item in select value from jsonb_array_elements(v_items) as element(value)
  loop
    perform public.save_dre_classification(
      v_row.organization_id,
      (v_item.value->>'recordId')::uuid,
      v_item.value->>'accountCode',
      v_item.value->>'treatment',
      coalesce((v_item.value->>'confidence')::numeric, 0),
      'suggested',
      left(coalesce(v_item.value->>'reason', 'Sugestão confirmada na Rubi.'), 2000),
      'manual',
      'dre-rules-v1',
      coalesce(v_item.value->'allocations', '[]'::jsonb)
    );
    v_applied := v_applied + 1;
  end loop;

  update public.agent_action_proposals
  set status = 'executed',
      executed_at = now(),
      decided_by = v_actor,
      decided_at = now(),
      execution_result = jsonb_build_object('applied', v_applied),
      updated_at = now()
  where id = v_row.id;

  insert into public.audit_events (
    organization_id, actor_id, event_type, entity_type, entity_id, metadata, actor_kind, agent_id
  ) values (
    v_row.organization_id, v_actor, 'rubi.tool.executed', 'rubi_tool', v_row.tool_name,
    jsonb_build_object('proposalId', v_row.id, 'applied', v_applied),
    'user', v_row.agent_id
  );

  return jsonb_build_object(
    'status', 'executed',
    'idempotent', false,
    'summary', v_applied::text || ' classificação(ões) gravada(s) na organização da sessão.'
  );
end;
$$;

revoke all on function public.create_rubi_action_proposal(uuid, text, text, text, text, jsonb, jsonb, text, text, text, text[], timestamptz) from public, anon;
revoke all on function public.complete_rubi_action_proposal(uuid, text, text, text, jsonb) from public, anon;
revoke all on function public.record_rubi_tool_audit(uuid, text, text, jsonb) from public, anon;
revoke all on function public.record_rubi_llm_usage(uuid, integer) from public, anon;
revoke all on function public.read_rubi_organization_grant(uuid) from public, anon;
revoke all on function public.rubi_tokens_used_today(uuid) from public, anon;
revoke all on function public.apply_rubi_classification_proposal(uuid, text, text) from public, anon;
revoke all on function public.rubi_assert_active_grant(uuid, text) from public, anon, authenticated;
grant execute on function public.create_rubi_action_proposal(uuid, text, text, text, text, jsonb, jsonb, text, text, text, text[], timestamptz) to authenticated;
grant execute on function public.complete_rubi_action_proposal(uuid, text, text, text, jsonb) to authenticated;
grant execute on function public.record_rubi_tool_audit(uuid, text, text, jsonb) to authenticated;
grant execute on function public.record_rubi_llm_usage(uuid, integer) to authenticated;
grant execute on function public.read_rubi_organization_grant(uuid) to authenticated;
grant execute on function public.rubi_tokens_used_today(uuid) to authenticated;
grant execute on function public.apply_rubi_classification_proposal(uuid, text, text) to authenticated;

comment on function public.create_rubi_action_proposal(uuid, text, text, text, text, jsonb, jsonb, text, text, text, text[], timestamptz) is
  'Cria proposta HITL da Rubi. Reutiliza a chave só quando o hash do payload e a impressão coincidem.';
comment on function public.complete_rubi_action_proposal(uuid, text, text, text, jsonb) is
  'Confirma ou recusa uma proposta da Rubi. A confirmação exige a impressão e o hash gravados.';
comment on function public.record_rubi_llm_usage(uuid, integer) is
  'Registra o uso de tokens da Rubi. O valor fica entre 1 e 8192 e o metadado não vem do cliente.';
