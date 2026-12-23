-- Rubi mãe: a Decisão pousa no fluxo de propostas aprovável.
--
-- A candidata da Decisão (inclusive confiança baixa) vira proposta pendente
-- do AGENTE em agent_action_proposals: requested_by nulo, para quem clicou
-- em "Consultar decisão" poder aprovar sem cair na regra de autoaprovação
-- (que continua valendo para propostas pedidas por uma pessoa). Escopo
-- estreito e fail-closed: só organização rsbuild/production, só admin de
-- plataforma owner/admin da mãe, só grant contratual de governança com as
-- duas capabilities de leitura, só ação fechada, executes=false no payload.
-- Dedupe: mesma idempotency_key pendente reutiliza, sem duplicar a fila.

create or replace function public.create_rubi_mother_decision_proposal_internal(
  p_organization_id uuid,
  p_action text,
  p_capability text,
  p_title text,
  p_summary text,
  p_payload jsonb,
  p_preview jsonb,
  p_idempotency_key text,
  p_payload_hash text,
  p_input_fingerprint text,
  p_expires_at timestamptz,
  p_origin text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_slug text;
  v_environment text;
  v_agent uuid;
  v_status text;
  v_capabilities jsonb;
  v_expires timestamptz;
  v_access_mode text;
  v_environments text[];
  v_existing public.agent_action_proposals%rowtype;
  v_id uuid;
begin
  if p_origin not in ('manual', 'cron') then
    raise exception 'origem_invalida' using errcode = '22023';
  end if;

  select o.slug, o.execution_environment into v_slug, v_environment
  from public.organizations o
  where o.id = p_organization_id;
  if v_slug is distinct from 'rsbuild' or v_environment is distinct from 'production' then
    raise exception 'jev_mother_only' using errcode = '42501';
  end if;

  if p_action not in ('revisar_concessoes', 'revisar_propostas_pendentes', 'completar_credenciais', 'aguardar') then
    raise exception 'acao_invalida' using errcode = '22023';
  end if;
  if p_capability not in ('generate_executive_memo', 'ler_acessos_auditoria') then
    raise exception 'sem_capacidade' using errcode = '42501';
  end if;
  if coalesce(p_payload->>'executes', '') is distinct from 'false'
     or coalesce(p_payload->>'source', '') is distinct from 'decisao'
     or coalesce(p_payload->>'action', '') is distinct from p_action then
    raise exception 'payload_invalido' using errcode = '22023';
  end if;
  if p_payload_hash !~ '^[a-f0-9]{64}$' or p_input_fingerprint !~ '^[a-f0-9]{64}$' then
    raise exception 'hash_invalido' using errcode = '22023';
  end if;
  if p_expires_at is null or p_expires_at <= now() or p_expires_at > now() + interval '14 days' then
    raise exception 'validade_invalida' using errcode = '22023';
  end if;
  if length(coalesce(p_title, '')) = 0 or length(p_title) > 200
     or length(coalesce(p_summary, '')) = 0 or length(p_summary) > 1000 then
    raise exception 'texto_invalido' using errcode = '22023';
  end if;

  select a.id into v_agent
  from public.agents a
  where a.slug = 'rubi' and a.status = 'active';
  if v_agent is null then
    raise exception 'agente_ausente' using errcode = '42501';
  end if;

  select g.status, g.capabilities, g.expires_at, g.access_mode, g.entitled_environments
    into v_status, v_capabilities, v_expires, v_access_mode, v_environments
  from public.agent_organization_grants g
  where g.agent_id = v_agent
    and g.organization_id = p_organization_id;
  if v_status is distinct from 'active'
     or v_access_mode is distinct from 'contractual'
     or v_environments is distinct from array['production']::text[]
     or (v_expires is not null and v_expires <= now())
     or coalesce(v_capabilities, '[]'::jsonb) is distinct from '["generate_executive_memo", "ler_acessos_auditoria"]'::jsonb then
    raise exception 'sem_grant' using errcode = '42501';
  end if;

  -- Dedupe: mesmo fato pendente reutiliza. Confiança pode variar entre
  -- consultas; fingerprint/tool/capability divergentes são conflito.
  select * into v_existing
  from public.agent_action_proposals p
  where p.organization_id = p_organization_id
    and p.idempotency_key = p_idempotency_key
    and p.status = 'pending';
  if found then
    if v_existing.input_fingerprint is distinct from p_input_fingerprint
       or v_existing.tool_name is distinct from 'decisao_governanca_mae'
       or v_existing.capability is distinct from p_capability
       or v_existing.agent_id is distinct from v_agent then
      raise exception 'proposta_divergente' using errcode = '22023';
    end if;
    insert into public.audit_events (
      organization_id, actor_id, event_type, entity_type, entity_id, metadata, actor_kind, agent_id
    ) values (
      p_organization_id, null, 'rubi.mother.decision.proposal_reused', 'agent_action_proposal', v_existing.id::text,
      jsonb_build_object(
        'proposalId', v_existing.id,
        'action', p_action,
        'capability', p_capability,
        'created', false,
        'reused', true,
        'executes', false,
        'origin', p_origin
      ),
      'agent', v_agent
    );
    return jsonb_build_object(
      'proposalId', v_existing.id,
      'created', false,
      'reused', true,
      'status', v_existing.status,
      'title', v_existing.title,
      'summary', v_existing.summary,
      'expiresAt', v_existing.expires_at
    );
  end if;

  begin
    insert into public.agent_action_proposals (
      agent_id, organization_id, action_type, title, summary, payload, status,
      tool_name, capability, approval_roles, idempotency_key, payload_hash,
      input_fingerprint, preview, expires_at, requested_by
    ) values (
      v_agent, p_organization_id, 'decisao_governanca_mae', p_title, p_summary,
      coalesce(p_payload, '{}'::jsonb), 'pending',
      'decisao_governanca_mae', p_capability, array['owner', 'admin']::text[],
      p_idempotency_key, p_payload_hash, p_input_fingerprint,
      coalesce(p_preview, '{}'::jsonb), p_expires_at, null
    )
    returning id into v_id;
  exception when unique_violation then
    select * into v_existing
    from public.agent_action_proposals p
    where p.organization_id = p_organization_id
      and p.idempotency_key = p_idempotency_key
      and p.status = 'pending';
    if not found
       or v_existing.input_fingerprint is distinct from p_input_fingerprint
       or v_existing.tool_name is distinct from 'decisao_governanca_mae' then
      raise exception 'proposta_divergente' using errcode = '22023';
    end if;
    return jsonb_build_object(
      'proposalId', v_existing.id,
      'created', false,
      'reused', true,
      'status', v_existing.status,
      'title', v_existing.title,
      'summary', v_existing.summary,
      'expiresAt', v_existing.expires_at
    );
  end;

  insert into public.audit_events (
    organization_id, actor_id, event_type, entity_type, entity_id, metadata, actor_kind, agent_id
  ) values (
    p_organization_id, null, 'rubi.mother.decision.proposal_created', 'agent_action_proposal', v_id::text,
    jsonb_build_object(
      'proposalId', v_id,
      'action', p_action,
      'capability', p_capability,
      'confidence', p_payload->'confidence',
      'lowConfidence', coalesce(p_payload->'lowConfidence', 'false'::jsonb),
      'created', true,
      'reused', false,
      'executes', false,
      'origin', p_origin
    ),
    'agent', v_agent
  );

  return jsonb_build_object(
    'proposalId', v_id,
    'created', true,
    'reused', false,
    'status', 'pending',
    'title', p_title,
    'summary', p_summary,
    'expiresAt', p_expires_at
  );
end;
$fn$;

revoke all on function public.create_rubi_mother_decision_proposal_internal(uuid, text, text, text, text, jsonb, jsonb, text, text, text, timestamptz, text) from public, anon, authenticated, service_role;

-- Despertar manual: só admin de plataforma owner/admin da mãe.
create or replace function public.create_rubi_mother_decision_proposal(
  p_organization_id uuid,
  p_action text,
  p_capability text,
  p_title text,
  p_summary text,
  p_payload jsonb,
  p_preview jsonb,
  p_idempotency_key text,
  p_payload_hash text,
  p_input_fingerprint text,
  p_expires_at timestamptz
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_actor uuid := auth.uid();
  v_role text;
begin
  if v_actor is null then
    raise exception 'unauthenticated' using errcode = '42501';
  end if;
  if not public.is_platform_administrator() then
    raise exception 'mother_governance_forbidden' using errcode = '42501';
  end if;
  select m.role::text into v_role
  from public.organization_memberships m
  where m.organization_id = p_organization_id and m.user_id = v_actor;
  if v_role is null or v_role not in ('owner', 'admin') then
    raise exception 'insufficient_role' using errcode = '42501';
  end if;
  return public.create_rubi_mother_decision_proposal_internal(
    p_organization_id, p_action, p_capability, p_title, p_summary, p_payload,
    p_preview, p_idempotency_key, p_payload_hash, p_input_fingerprint, p_expires_at, 'manual'
  );
end;
$fn$;

-- Despertar programado: só service_role (rota cron protegida por segredo no
-- servidor). Nenhum usuário autenticado chama esta porta.
create or replace function public.create_rubi_mother_decision_proposal_system(
  p_organization_id uuid,
  p_action text,
  p_capability text,
  p_title text,
  p_summary text,
  p_payload jsonb,
  p_preview jsonb,
  p_idempotency_key text,
  p_payload_hash text,
  p_input_fingerprint text,
  p_expires_at timestamptz
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
begin
  return public.create_rubi_mother_decision_proposal_internal(
    p_organization_id, p_action, p_capability, p_title, p_summary, p_payload,
    p_preview, p_idempotency_key, p_payload_hash, p_input_fingerprint, p_expires_at, 'cron'
  );
end;
$fn$;

revoke all on function public.create_rubi_mother_decision_proposal(uuid, text, text, text, text, jsonb, jsonb, text, text, text, timestamptz) from public, anon;
grant execute on function public.create_rubi_mother_decision_proposal(uuid, text, text, text, text, jsonb, jsonb, text, text, text, timestamptz) to authenticated;
revoke all on function public.create_rubi_mother_decision_proposal_system(uuid, text, text, text, text, jsonb, jsonb, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.create_rubi_mother_decision_proposal_system(uuid, text, text, text, text, jsonb, jsonb, text, text, text, timestamptz) to service_role;

comment on function public.create_rubi_mother_decision_proposal(uuid, text, text, text, text, jsonb, jsonb, text, text, text, timestamptz) is
  'Cria/reutiliza proposta pendente do agente a partir da Decisão da Rubi mãe (manual). requested_by nulo, executes=false, dedupe por fato determinístico.';
comment on function public.create_rubi_mother_decision_proposal_system(uuid, text, text, text, text, jsonb, jsonb, text, text, text, timestamptz) is
  'Mesma proposta da mãe pelo despertar programado; só service_role via cron protegido.';
