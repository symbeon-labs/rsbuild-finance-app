begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(12);

select ok(
  (select prosecdef from pg_proc where proname = 'create_rubi_mother_decision_proposal'),
  'mother decision proposal RPC is security definer'
);
select ok(
  has_function_privilege('authenticated', 'public.create_rubi_mother_decision_proposal(uuid,text,text,text,text,jsonb,jsonb,text,text,text,timestamp with time zone)', 'EXECUTE'),
  'authenticated can call the mother decision proposal RPC'
);
select ok(
  not has_function_privilege('anon', 'public.create_rubi_mother_decision_proposal(uuid,text,text,text,text,jsonb,jsonb,text,text,text,timestamp with time zone)', 'EXECUTE'),
  'anon cannot call the mother decision proposal RPC'
);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values ('f7111111-7111-4711-8711-711111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'mae-owner@test.invalid', '', now(), now(), now())
on conflict (id) do nothing;

insert into public.organizations (id, legal_name, display_name, slug, execution_environment)
values ('f7333333-7333-4733-8733-733333333333', 'RSBUILD Teste', 'RSBUILD Teste', 'rsbuild', 'production')
on conflict (slug) do nothing;

insert into public.platform_administrators (user_id, reason)
values ('f7111111-7111-4711-8711-711111111111', 'pgTAP mãe')
on conflict (user_id) do update set revoked_at = null;

insert into public.organization_memberships (organization_id, user_id, role)
select o.id, 'f7111111-7111-4711-8711-711111111111', 'owner'::public.rsbuild_member_role
from public.organizations o where o.slug = 'rsbuild'
on conflict do nothing;

insert into public.agent_organization_grants (
  agent_id, organization_id, capabilities, status, access_mode, entitled_environments, expires_at, daily_token_budget
)
select a.id, o.id, '["generate_executive_memo", "ler_acessos_auditoria"]'::jsonb,
       'active', 'contractual', array['production']::text[], now() + interval '90 days', 200000
from public.agents a, public.organizations o
where a.slug = 'rubi' and o.slug = 'rsbuild'
on conflict (agent_id, organization_id) do update set
  capabilities = excluded.capabilities,
  status = 'active',
  access_mode = 'contractual',
  entitled_environments = array['production']::text[],
  expires_at = now() + interval '90 days';

select set_config('request.jwt.claim.sub', 'f7111111-7111-4711-8711-711111111111', true);

create temporary table mae_result as
select public.create_rubi_mother_decision_proposal(
  (select id from public.organizations where slug = 'rsbuild'),
  'revisar_propostas_pendentes',
  'generate_executive_memo',
  'Revisão (confiança baixa): Revisar propostas pendentes',
  'Confiança baixa — proposta de revisão criada para você decidir.',
  '{"source":"decisao","action":"revisar_propostas_pendentes","confidence":0.42,"lowConfidence":true,"executes":false}'::jsonb,
  '{"source":"decisao","action":"revisar_propostas_pendentes","executes":false}'::jsonb,
  'rubi-mae-decisao:pgtap-fingerprint',
  repeat('a', 64),
  repeat('b', 64),
  now() + interval '7 days'
) as result;

select ok((select (result->>'created')::boolean from mae_result), 'first consult creates the proposal');
select ok(
  exists (
    select 1 from public.agent_action_proposals p
    join mae_result r on p.id = (r.result->>'proposalId')::uuid
    where p.status = 'pending'
      and p.requested_by is null
      and p.tool_name = 'decisao_governanca_mae'
      and p.capability = 'generate_executive_memo'
      and p.approval_roles = array['owner', 'admin']::text[]
      and p.payload->>'executes' = 'false'
  ),
  'proposal is pending, agent-requested and non-executing'
);

create temporary table mae_reuse as
select public.create_rubi_mother_decision_proposal(
  (select id from public.organizations where slug = 'rsbuild'),
  'revisar_propostas_pendentes',
  'generate_executive_memo',
  'Revisão (confiança baixa): Revisar propostas pendentes',
  'Confiança baixa — proposta de revisão criada para você decidir.',
  '{"source":"decisao","action":"revisar_propostas_pendentes","confidence":0.57,"lowConfidence":false,"executes":false}'::jsonb,
  '{"source":"decisao","action":"revisar_propostas_pendentes","executes":false}'::jsonb,
  'rubi-mae-decisao:pgtap-fingerprint',
  repeat('c', 64),
  repeat('b', 64),
  now() + interval '7 days'
) as result;

select ok(
  (select (result->>'reused')::boolean from mae_reuse)
    and (select result->>'proposalId' from mae_reuse) = (select result->>'proposalId' from mae_result),
  'same deterministic fact reuses the pending proposal even if confidence changed'
);
select ok(
  (select count(*) from public.agent_action_proposals where idempotency_key = 'rubi-mae-decisao:pgtap-fingerprint' and status = 'pending') = 1,
  'reuse does not duplicate the queue'
);
select ok(
  exists (
    select 1 from public.audit_events e
    join mae_result r on e.metadata->>'proposalId' = r.result->>'proposalId'
    where e.event_type = 'rubi.mother.decision.proposal_created'
      and e.actor_kind = 'agent'
      and e.actor_id = 'f7111111-7111-4711-8711-711111111111'::uuid
      and e.metadata->>'executes' = 'false'
  ),
  'creation is audited as agent, non-executing'
);
select ok(
  exists (
    select 1 from public.audit_events e
    join mae_result r on e.metadata->>'proposalId' = r.result->>'proposalId'
    where e.event_type = 'rubi.mother.decision.proposal_reused'
      and e.actor_kind = 'agent'
  ),
  'reuse is audited as agent'
);

select throws_ok(
  $$select public.create_rubi_mother_decision_proposal(
    (select id from public.organizations where slug = 'rsbuild'),
    'conceder_acesso', 'generate_executive_memo', 'x', 'y',
    '{"source":"decisao","action":"conceder_acesso","executes":false}'::jsonb, '{}'::jsonb,
    'rubi-mae-decisao:pgtap-bad', repeat('a', 64), repeat('b', 64), now() + interval '7 days')$$,
  '22023', 'acao_invalida', 'action outside the closed set is refused'
);
select throws_ok(
  $$select public.create_rubi_mother_decision_proposal(
    (select id from public.organizations where slug = 'rsbuild'),
    'aguardar', 'build_batch_settlement', 'x', 'y',
    '{"source":"decisao","action":"aguardar","executes":false}'::jsonb, '{}'::jsonb,
    'rubi-mae-decisao:pgtap-bad2', repeat('a', 64), repeat('b', 64), now() + interval '7 days')$$,
  '42501', 'sem_capacidade', 'capability outside the mother grant is refused'
);
select throws_ok(
  $$select public.create_rubi_mother_decision_proposal(
    (select id from public.organizations where slug = 'rsbuild'),
    'aguardar', 'generate_executive_memo', 'x', 'y',
    '{"source":"decisao","action":"aguardar","executes":true}'::jsonb, '{}'::jsonb,
    'rubi-mae-decisao:pgtap-bad3', repeat('a', 64), repeat('b', 64), now() + interval '7 days')$$,
  '22023', 'payload_invalido', 'executing payload is refused'
);

select * from finish();
rollback;
