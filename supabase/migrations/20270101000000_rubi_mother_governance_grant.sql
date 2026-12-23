-- Rubi mãe (workspace RSBUILD) — concessão mínima de governança.
--
-- Escopo deliberadamente estreito: somente leitura/governança
-- (generate_executive_memo + ler_acessos_auditoria), production, contractual.
-- Nada financeiro, nada de escrita, nada de logística. A concessão habilita a
-- consulta governada ao JEV da mãe; ela não executa ação alguma sozinha.
--
-- Idempotente: se o grant Rubi -> rsbuild já existir, ele é ajustado para
-- este escopo sem duplicar. Uma validade futura já existente é preservada;
-- grant novo, sem validade ou vencido recebe 90 dias, coerente com os grants
-- Rubi existentes (200.000 tokens/dia). Em banco novo sem a organização
-- rsbuild (fixture/CI), a migration é no-op com notice — a rota da mãe
-- continua fail-closed sem grant.

begin;

do $$
declare
  v_agent_id uuid;
  v_organization_id uuid;
  v_environment text;
  v_grant public.agent_organization_grants%rowtype;
  v_capabilities constant jsonb := '["generate_executive_memo","ler_acessos_auditoria"]'::jsonb;
  v_expires_at timestamptz;
  v_changed boolean := false;
begin
  select id into v_agent_id
  from public.agents
  where slug = 'rubi';

  select id, execution_environment into v_organization_id, v_environment
  from public.organizations
  where slug = 'rsbuild';

  if v_agent_id is null or v_organization_id is null then
    raise notice 'rubi_mother_governance_grant: agente rubi ou organização rsbuild ausente; nenhum grant criado';
    return;
  end if;

  if coalesce(v_environment, 'production') <> 'production' then
    raise exception 'rubi_mother_organization_must_be_production'
      using errcode = '22023';
  end if;

  select * into v_grant
  from public.agent_organization_grants
  where agent_id = v_agent_id
    and organization_id = v_organization_id
  for update;

  if v_grant.id is null then
    v_expires_at := now() + interval '90 days';
    insert into public.agent_organization_grants (
      agent_id,
      organization_id,
      capabilities,
      status,
      access_mode,
      entitled_environments,
      daily_token_budget,
      expires_at,
      granted_by
    ) values (
      v_agent_id,
      v_organization_id,
      v_capabilities,
      'active',
      'contractual',
      array['production']::text[],
      200000,
      v_expires_at,
      null
    )
    returning * into v_grant;
    v_changed := true;
  else
    v_expires_at := case
      when v_grant.expires_at is not null and v_grant.expires_at > now()
        then v_grant.expires_at
      else now() + interval '90 days'
    end;

    if v_grant.capabilities is distinct from v_capabilities
       or v_grant.status is distinct from 'active'
       or v_grant.access_mode is distinct from 'contractual'
       or v_grant.entitled_environments is distinct from array['production']::text[]
       or v_grant.daily_token_budget is distinct from 200000
       or v_grant.expires_at is distinct from v_expires_at then
      update public.agent_organization_grants
      set capabilities = v_capabilities,
          status = 'active',
          access_mode = 'contractual',
          entitled_environments = array['production']::text[],
          daily_token_budget = 200000,
          expires_at = v_expires_at,
          updated_at = now()
      where id = v_grant.id
      returning * into v_grant;
      v_changed := true;
    end if;
  end if;

  if v_changed then
    insert into public.audit_events (
      organization_id,
      actor_id,
      event_type,
      entity_type,
      entity_id,
      metadata,
      actor_kind,
      agent_id
    ) values (
      v_organization_id,
      null,
      'rubi.mother.grant.configured',
      'agent_organization_grant',
      v_grant.id::text,
      jsonb_build_object(
        'agentSlug', 'rubi',
        'organizationSlug', 'rsbuild',
        'capabilities', v_capabilities,
        'accessMode', 'contractual',
        'environments', jsonb_build_array('production'),
        'dailyTokenBudget', 200000,
        'expiresAt', v_grant.expires_at,
        'executes', false
      ),
      'system',
      v_agent_id
    );
  end if;
end;
$$;

commit;
