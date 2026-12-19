begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(7);

select has_column('public', 'organizations', 'execution_environment', 'workspace environment is provisioned on the organization');

insert into public.organizations (id, legal_name, display_name, slug, execution_environment)
values
  ('e1111111-1111-4111-8111-111111111111', 'Rubi QA Ltda', 'Rubi QA', 'rubi_qa_fixture', 'qa'),
  ('e2222222-2222-4222-8222-222222222222', 'Rubi Sandbox Ltda', 'Rubi Sandbox', 'rubi_sandbox_fixture', 'sandbox'),
  ('e3333333-3333-4333-8333-333333333333', 'Rubi Production Ltda', 'Rubi Production', 'rubi_production_fixture', 'production'),
  ('e4444444-4444-4444-8444-444444444444', 'Rubi Mismatch Ltda', 'Rubi Mismatch', 'rubi_mismatch_fixture', 'production'),
  ('e5555555-5555-4555-8555-555555555555', 'Rubi No Entitlement Ltda', 'Rubi No Entitlement', 'rubi_no_entitlement_fixture', 'qa'),
  ('e6666666-6666-4666-8666-666666666666', 'Rubi Noncontractual Ltda', 'Rubi Noncontractual', 'rubi_noncontractual_fixture', 'production')
on conflict (id) do nothing;

insert into public.agent_organization_grants (agent_id, organization_id, capabilities, status, access_mode, entitled_environments)
select a.id, v.organization_id, '["build_batch_settlement"]'::jsonb, 'active', v.access_mode, v.environments
from public.agents a
cross join (values
  ('e1111111-1111-4111-8111-111111111111'::uuid, 'internal'::text, array['qa']::text[]),
  ('e2222222-2222-4222-8222-222222222222'::uuid, 'internal'::text, array['sandbox']::text[]),
  ('e3333333-3333-4333-8333-333333333333'::uuid, 'contractual'::text, array['production']::text[]),
  ('e4444444-4444-4444-8444-444444444444'::uuid, 'contractual'::text, array['qa']::text[]),
  ('e5555555-5555-4555-8555-555555555555'::uuid, 'internal'::text, null::text[]),
  ('e6666666-6666-4666-8666-666666666666'::uuid, 'internal'::text, array['production']::text[])
) as v(organization_id, access_mode, environments)
where a.slug = 'rubi'
on conflict (agent_id, organization_id) do update set
  capabilities = excluded.capabilities,
  status = excluded.status,
  access_mode = excluded.access_mode,
  entitled_environments = excluded.entitled_environments;

select lives_ok(
  $$select public.rubi_assert_active_grant('e1111111-1111-4111-8111-111111111111', 'build_batch_settlement')$$,
  'QA workspace accepts an explicit QA entitlement'
);
select lives_ok(
  $$select public.rubi_assert_active_grant('e2222222-2222-4222-8222-222222222222', 'build_batch_settlement')$$,
  'sandbox workspace accepts an explicit sandbox entitlement'
);
select lives_ok(
  $$select public.rubi_assert_active_grant('e3333333-3333-4333-8333-333333333333', 'build_batch_settlement')$$,
  'production workspace accepts a contractual production entitlement'
);
select throws_ok(
  $$select public.rubi_assert_active_grant('e4444444-4444-4444-8444-444444444444', 'build_batch_settlement')$$,
  '42501', null,
  'production workspace rejects a QA-only grant'
);
select throws_ok(
  $$select public.rubi_assert_active_grant('e5555555-5555-4555-8555-555555555555', 'build_batch_settlement')$$,
  '42501', null,
  'workspace without an environment entitlement is blocked'
);

select throws_ok(
  $select public.rubi_assert_active_grant('e6666666-6666-4666-8666-666666666666', 'build_batch_settlement')$,
  '42501', null,
  'production workspace rejects a non-contractual grant'
);

select * from finish();
rollback;