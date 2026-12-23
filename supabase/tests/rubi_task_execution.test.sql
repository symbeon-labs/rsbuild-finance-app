begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(65);

select ok(
  exists (select 1 from public.agents where slug = 'rubi'),
  'rubi agent is registered'
);
select ok(
  exists (select 1 from public.agents where slug = 'rs-guardiao'),
  'rs-guardiao seed remains'
);
select ok(
  (select count(*)::int from public.agent_organization_grants g
    join public.agents a on a.id = g.agent_id
    join public.organizations o on o.id = g.organization_id
    where a.slug = 'rubi' and o.slug <> 'rsbuild') = 0,
  'rubi grants stay out of client organizations; only the RSBUILD mother may be granted'
);
select has_column('public', 'organizations', 'execution_environment', 'organizations carry a provisioned execution environment');
select has_column('public', 'agent_action_proposals', 'idempotency_key', 'proposals keep an idempotency key');
select has_column('public', 'agent_action_proposals', 'payload_hash', 'proposals keep a payload hash');
select has_column('public', 'agent_action_proposals', 'expires_at', 'proposals expire');
select has_column('public', 'agent_action_proposals', 'requested_by', 'proposals record the requester');
select has_column('public', 'agent_action_proposals', 'input_fingerprint', 'proposals store the input fingerprint');
select has_column('public', 'agent_action_proposals', 'preview', 'proposals store a preview');
select has_column('public', 'agent_action_proposals', 'execution_result', 'proposals store the execution result');
select has_column('public', 'agent_action_proposals', 'tool_name', 'proposals name the tool');
select has_column('public', 'agent_action_proposals', 'capability', 'proposals name the capability');
select has_column('public', 'agent_action_proposals', 'approval_roles', 'proposals store approval roles');
select has_column('public', 'agent_organization_grants', 'daily_token_budget', 'grants can override the daily token budget');
select ok(
  (select relrowsecurity from pg_class where oid = 'public.agent_action_proposals'::regclass),
  'proposals keep row level security'
);
select ok(
  (select relrowsecurity from pg_class where oid = 'public.agent_organization_grants'::regclass),
  'grants keep row level security'
);
select ok(
  (select prosecdef from pg_proc where proname = 'create_rubi_action_proposal'),
  'create_rubi_action_proposal is security definer'
);
select ok(
  (select prosecdef from pg_proc where proname = 'complete_rubi_action_proposal'),
  'complete_rubi_action_proposal is security definer'
);
select ok(
  (select prosecdef from pg_proc where proname = 'record_rubi_tool_audit'),
  'record_rubi_tool_audit is security definer'
);
select ok(
  has_function_privilege('authenticated', 'public.create_rubi_action_proposal(uuid,text,text,text,text,jsonb,jsonb,text,text,text,text[],timestamp with time zone)', 'EXECUTE'),
  'authenticated can create a rubi proposal through the function'
);
select ok(
  has_function_privilege('authenticated', 'public.complete_rubi_action_proposal(uuid,text,text,text,jsonb)', 'EXECUTE'),
  'authenticated can complete a rubi proposal through the function'
);
select ok(
  has_function_privilege('authenticated', 'public.record_rubi_tool_audit(uuid,text,text,jsonb)', 'EXECUTE'),
  'authenticated can record rubi audit through the function'
);
select ok(
  not has_function_privilege('anon', 'public.create_rubi_action_proposal(uuid,text,text,text,text,jsonb,jsonb,text,text,text,text[],timestamp with time zone)', 'EXECUTE'),
  'anon cannot create a rubi proposal'
);
select ok(
  not has_function_privilege('anon', 'public.complete_rubi_action_proposal(uuid,text,text,text,jsonb)', 'EXECUTE'),
  'anon cannot complete a rubi proposal'
);
select ok(
  not has_function_privilege('anon', 'public.record_rubi_tool_audit(uuid,text,text,jsonb)', 'EXECUTE'),
  'anon cannot record rubi audit'
);
select ok(
  (select prosecdef from pg_proc where proname = 'record_rubi_llm_usage'),
  'record_rubi_llm_usage is security definer'
);
select ok(
  has_function_privilege('authenticated', 'public.record_rubi_llm_usage(uuid,integer)', 'EXECUTE'),
  'authenticated can record rubi token usage through the function'
);
select ok(
  not has_function_privilege('anon', 'public.record_rubi_llm_usage(uuid,integer)', 'EXECUTE'),
  'anon cannot record rubi token usage'
);
select ok(
  (select pg_get_functiondef(oid) not like '%rubi.llm.usage%'
     and pg_get_functiondef(oid) not like '%rubi.tool.executed%'
   from pg_proc where proname = 'record_rubi_tool_audit'),
  'generic audit cannot write the token meter or execution events'
);
select ok(
  (select pg_get_functiondef(oid) like '%proposta_divergente%'
   from pg_proc where proname = 'create_rubi_action_proposal'),
  'proposal reuse rejects a different payload hash'
);
select ok(
  (select pg_get_functiondef(oid) like '%tokens_invalidos%'
   from pg_proc where proname = 'record_rubi_llm_usage'),
  'token usage rejects values outside 1..8192'
);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
  ('f1111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rubi-owner@test.invalid', '', now(), now(), now()),
  ('f1212121-1212-4212-8212-121212121212', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rubi-operator@test.invalid', '', now(), now(), now()),
  ('f1313131-1313-4313-8313-131313131313', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'rubi-viewer@test.invalid', '', now(), now(), now())
on conflict (id) do nothing;

insert into public.organizations (id, legal_name, display_name, slug, execution_environment)
values
  ('f3333333-3333-4333-8333-333333333333', 'Rubi Exec QA Ltda', 'Rubi Exec QA', 'rubi_exec_qa', 'qa'),
  ('f3434343-3434-4343-8343-343434343434', 'Rubi Sem Grant QA Ltda', 'Rubi Sem Grant', 'rubi_sem_grant_qa', 'qa')
on conflict (id) do nothing;

insert into public.organization_memberships (organization_id, user_id, role)
values
  ('f3333333-3333-4333-8333-333333333333', 'f1111111-1111-4111-8111-111111111111', 'owner'::public.rsbuild_member_role),
  ('f3333333-3333-4333-8333-333333333333', 'f1212121-1212-4212-8212-121212121212', 'operator'::public.rsbuild_member_role),
  ('f3333333-3333-4333-8333-333333333333', 'f1313131-1313-4313-8313-131313131313', 'viewer'::public.rsbuild_member_role),
  ('f3434343-3434-4343-8343-343434343434', 'f1111111-1111-4111-8111-111111111111', 'owner'::public.rsbuild_member_role)
on conflict do nothing;

insert into public.agent_organization_grants (
  agent_id, organization_id, capabilities, status, access_mode, entitled_environments
)
select a.id, 'f3333333-3333-4333-8333-333333333333', '["build_batch_settlement"]'::jsonb, 'active', 'internal', array['qa']::text[]
from public.agents a
where a.slug = 'rubi'
on conflict (agent_id, organization_id) do nothing;

insert into public.agent_action_proposals (
  id, agent_id, organization_id, action_type, title, summary, payload, status,
  tool_name, capability, approval_roles, input_fingerprint, payload_hash, expires_at, requested_by
)
select
  'f5555555-5555-4555-8555-555555555555',
  a.id,
  'f3333333-3333-4333-8333-333333333333',
  'preparar_lote_baixa',
  'Lote de teste',
  'Prévia',
  '{}'::jsonb,
  'pending',
  'preparar_lote_baixa',
  'build_batch_settlement',
  array['owner', 'admin']::text[],
  'fp-lote',
  repeat('ab', 32),
  now() + interval '1 day',
  'f1111111-1111-4111-8111-111111111111'
from public.agents a
where a.slug = 'rubi';

select lives_ok(
  $$insert into public.agent_action_proposals (
      id, agent_id, organization_id, action_type, title, summary, payload, status,
    tool_name, capability, approval_roles, idempotency_key, payload_hash,
    input_fingerprint, preview, expires_at, requested_by
    )
    select
      'f5656565-5656-4565-8565-656565656565',
      a.id,
      'f3434343-3434-4343-8343-343434343434',
      'guardiao_action',
      'Ação Guardião',
      'Proposta de outro agente sem grant Rubi',
      '{}'::jsonb,
      'pending',
      'guardiao_action',
      'guardiao_capability',
      array['owner']::text[],
      'guardiao-idempotency-key',
      repeat('cd', 32),
      'guardiao-fingerprint',
      '{}'::jsonb,
      now() + interval '1 day',
      'f1111111-1111-4111-8111-111111111111'
    from public.agents a
    where a.slug = 'rs-guardiao'$$,
  'proposal inserts for rs-guardiao do not require a Rubi grant'
);

set local role authenticated;
select set_config('request.jwt.claim.sub', 'f1212121-1212-4212-8212-121212121212', true);

select throws_ok(
  $$select public.complete_rubi_action_proposal(
      'f5555555-5555-4555-8555-555555555555',
      'confirm',
      'fp-lote',
      repeat('ab', 32),
      '{}'::jsonb
    )$$,
  '42501',
  null,
  'operator cannot complete a batch settlement proposal'
);

select set_config('request.jwt.claim.sub', 'f1111111-1111-4111-8111-111111111111', true);

select is(
  (public.complete_rubi_action_proposal(
    'f5555555-5555-4555-8555-555555555555',
    'confirm',
    'fp-lote',
    repeat('ab', 32),
    '{"erpWrite":false}'::jsonb
  ))->>'status',
  'approved',
  'owner can approve a batch settlement proposal without claiming execution'
);

select is(
  (public.complete_rubi_action_proposal(
    'f5555555-5555-4555-8555-555555555555',
    'confirm',
    'fp-lote',
    repeat('ab', 32),
    '{"erpWrite":false}'::jsonb
  ))->>'idempotent',
  'true',
  'a second confirmation is idempotent'
);

select is(
  (select status::text from public.agent_action_proposals where id = 'f5555555-5555-4555-8555-555555555555'),
  'approved',
  'approval-only proposal is persisted with approved status'
);

select is(
  (select count(*)::int from public.audit_events
    where event_type = 'rubi.tool.approved'
      and metadata->>'proposalId' = 'f5555555-5555-4555-8555-555555555555'),
  1,
  'approval is recorded as a distinct audit event'
);

select throws_ok(
  $$insert into public.agent_action_proposals (agent_id, organization_id, action_type, title)
    values (
      (select id from public.agents where slug = 'rubi'),
      'f3333333-3333-4333-8333-333333333333',
      'direto',
      'Direto'
    )$$,
  '42501',
  null,
  'authenticated cannot insert proposals directly'
);

select throws_ok(
  $$select public.create_rubi_action_proposal(
      'f3434343-3434-4343-8343-343434343434',
      'preparar_lote_baixa',
      'build_batch_settlement',
      'Sem grant',
      'Sem grant',
      '{}'::jsonb,
      '{}'::jsonb,
      'chave-sem-grant',
      'hash',
      'fp',
      array['owner','admin']::text[],
      now() + interval '1 day'
    )$$,
  '42501',
  null,
  'create fails without an active rubi grant'
);

select set_config('request.jwt.claim.sub', 'f1313131-1313-4313-8313-131313131313', true);
select lives_ok(
  $$select public.record_rubi_llm_usage('f3333333-3333-4333-8333-333333333333', 10)$$,
  'viewer with an active grant records token usage'
);

select set_config('request.jwt.claim.sub', 'f1111111-1111-4111-8111-111111111111', true);
select throws_ok(
  $$select public.record_rubi_llm_usage('f3333333-3333-4333-8333-333333333333', -1)$$,
  '22023',
  null,
  'negative token counts are rejected'
);
select throws_ok(
  $$select public.record_rubi_tool_audit(
      'f3333333-3333-4333-8333-333333333333',
      'rubi.llm.usage',
      'llm',
      '{"tokens":-1}'::jsonb
    )$$,
  '22023',
  null,
  'generic audit rejects token meter events'
);
select ok(
  public.create_rubi_action_proposal(
    'f3333333-3333-4333-8333-333333333333',
    'preparar_lote_baixa',
    'build_batch_settlement',
    'Lote',
    'Resumo',
    '{"pairs":[]}'::jsonb,
    '{}'::jsonb,
    'chave-idem-rubi',
    repeat('ab', 32),
    'fp-1',
    array['owner', 'admin']::text[],
    now() + interval '1 day'
  ) is not null,
  'owner creates a rubi proposal'
);
select throws_ok(
  $$select public.create_rubi_action_proposal(
      'f3333333-3333-4333-8333-333333333333',
      'preparar_lote_baixa',
      'build_batch_settlement',
      'Lote',
      'Resumo',
      '{"pairs":[{"titleId":"atacante"}]}'::jsonb,
      '{}'::jsonb,
      'chave-idem-rubi',
      repeat('cd', 32),
      'fp-1',
      array['owner', 'admin']::text[],
      now() + interval '1 day'
    )$$,
  '22023',
  null,
  'the same idempotency key does not reuse a different payload'
);

select ok(
  (select prosecdef from pg_proc where proname = 'read_rubi_organization_grant'),
  'read_rubi_organization_grant is security definer'
);
select ok(
  (select prosecdef from pg_proc where proname = 'rubi_tokens_used_today'),
  'rubi_tokens_used_today is security definer'
);
select ok(
  (select prosecdef from pg_proc where proname = 'apply_rubi_classification_proposal'),
  'apply_rubi_classification_proposal is security definer'
);
select ok(
  has_function_privilege('authenticated', 'public.read_rubi_organization_grant(uuid)', 'EXECUTE'),
  'authenticated can read the rubi grant through the function'
);
select ok(
  has_function_privilege('authenticated', 'public.rubi_tokens_used_today(uuid)', 'EXECUTE'),
  'authenticated can read the daily token sum'
);
select ok(
  has_function_privilege('authenticated', 'public.apply_rubi_classification_proposal(uuid,text,text)', 'EXECUTE'),
  'authenticated can apply a confirmed classification through the function'
);
select ok(
  not has_function_privilege('anon', 'public.read_rubi_organization_grant(uuid)', 'EXECUTE'),
  'anon cannot read the rubi grant'
);
select ok(
  not has_function_privilege('anon', 'public.rubi_tokens_used_today(uuid)', 'EXECUTE'),
  'anon cannot read the daily token sum'
);
select ok(
  not has_function_privilege('anon', 'public.apply_rubi_classification_proposal(uuid,text,text)', 'EXECUTE'),
  'anon cannot apply a classification'
);
select is(
  (select count(*)::int from public.agents),
  0,
  'member still cannot inspect the global agent registry'
);
select is(
  (select status from public.read_rubi_organization_grant('f3333333-3333-4333-8333-333333333333')),
  'active',
  'member reads only the rubi grant through the function'
);
select is(
  public.rubi_tokens_used_today('f3333333-3333-4333-8333-333333333333'),
  10,
  'viewer usage counts toward the daily token sum'
);
select ok(
  (select prosecdef from pg_proc where proname = 'rubi_assert_active_grant'),
  'rubi_assert_active_grant is security definer'
);
select ok(
  not has_function_privilege('authenticated', 'public.rubi_assert_active_grant(uuid,text)', 'EXECUTE'),
  'authenticated cannot call the grant check directly'
);
select ok(
  not has_function_privilege('anon', 'public.rubi_assert_active_grant(uuid,text)', 'EXECUTE'),
  'anon cannot call the grant check directly'
);
reset role;

create or replace function public.test_fail_rubi_rejection_audit()
returns trigger
language plpgsql
as $$
begin
  if new.event_type = 'rubi.tool.rejected' then
    raise exception 'forced_audit_failure';
  end if;
  return new;
end;
$$;
create trigger test_fail_rubi_rejection_audit
before insert on public.audit_events
for each row execute function public.test_fail_rubi_rejection_audit();

select throws_ok(
  $$select public.complete_rubi_action_proposal(
      (select id from public.agent_action_proposals where idempotency_key = 'chave-idem-rubi' and status = 'pending'),
      'decline',
      'fp-1',
      repeat('ab', 32),
      '{}'::jsonb
    )$$,
  'P0001',
  null,
  'audit failure aborts the rejection transaction'
);

select is(
  (select status::text from public.agent_action_proposals where idempotency_key = 'chave-idem-rubi' and status = 'pending'),
  'pending',
  'proposal remains pending when rejection audit fails'
);

drop trigger test_fail_rubi_rejection_audit on public.audit_events;
drop function public.test_fail_rubi_rejection_audit();

set local role authenticated;
select set_config('request.jwt.claim.sub', 'f1111111-1111-4111-8111-111111111111', true);

select lives_ok(
  $$select public.complete_rubi_action_proposal(
      (select id from public.agent_action_proposals where idempotency_key = 'chave-idem-rubi' and status = 'pending'),
      'decline',
      'fp-1',
      repeat('ab', 32),
      '{}'::jsonb
    )$$,
  'owner declines the pending proposal'
);

select is(
  (select count(*)::int from public.audit_events
    where event_type = 'rubi.tool.rejected'
      and metadata->>'decision' = 'decline'),
  1,
  'rejection is recorded exactly once by the database transaction'
);
select ok(
  public.create_rubi_action_proposal(
    'f3333333-3333-4333-8333-333333333333',
    'preparar_lote_baixa',
    'build_batch_settlement',
    'Lote de novo',
    'Resumo',
    '{"pairs":[]}'::jsonb,
    '{}'::jsonb,
    'chave-idem-rubi',
    repeat('ab', 32),
    'fp-1',
    array['owner', 'admin']::text[],
    now() + interval '1 day'
  ) is distinct from (
    select id from public.agent_action_proposals
    where idempotency_key = 'chave-idem-rubi' and status = 'rejected'
  ),
  'a declined proposal does not block the same request'
);

select finish();
rollback;
