begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(4);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
 ('b1111111-1111-4111-8111-111111111111','00000000-0000-0000-0000-000000000000','authenticated','authenticated','b2b-owner@test.invalid','',now(),now(),now()),
 ('b2222222-2222-4222-8222-222222222222','00000000-0000-0000-0000-000000000000','authenticated','authenticated','b2b-operator@test.invalid','',now(),now(),now()),
 ('b3333333-3333-4333-8333-333333333333','00000000-0000-0000-0000-000000000000','authenticated','authenticated','b2b-client@test.invalid','',now(),now(),now())
on conflict (id) do nothing;

insert into public.organizations (id, legal_name, display_name, slug)
values
 ('b4444444-4444-4444-8444-444444444444','RSBUILD B2B Ltda','RSBUILD B2B','rsbuild'),
 ('b5555555-5555-4555-8555-555555555555','Cliente B2B Ltda','Cliente B2B','client_b2b')
on conflict (id) do nothing;

insert into public.organization_memberships (organization_id, user_id, role)
values
 ('b4444444-4444-4444-8444-444444444444','b1111111-1111-4111-8111-111111111111','owner'),
 ('b4444444-4444-4444-8444-444444444444','b2222222-2222-4222-8222-222222222222','operator'),
 ('b5555555-5555-4555-8555-555555555555','b3333333-3333-4333-8333-333333333333','viewer')
on conflict do nothing;

insert into public.projects (
  managing_organization_id, client_organization_id, client_display_name,
  project_key, name, description, status, engagement_type, budget_minor
)
values (
 'b4444444-4444-4444-8444-444444444444',
 'b5555555-5555-4555-8555-555555555555',
 'Cliente B2B',
 'b2b-security-test',
 'Projeto B2B Security Test',
 'Validates commercial data isolation',
 'planning',
 'collaboration',
 150000
);

insert into public.project_organization_access (
 project_id, managing_organization_id, client_organization_id, access_level
)
select id, managing_organization_id, client_organization_id, 'viewer'
from public.projects where project_key = 'b2b-security-test';

insert into public.collaboration_access_logs (project_id, user_id, resource_type, action, metadata)
select id, 'b1111111-1111-4111-8111-111111111111', 'project', 'view', '{"source":"pgtap"}'::jsonb
from public.projects where project_key = 'b2b-security-test';

select ok(
 has_table_privilege('authenticated', 'public.collaboration_access_logs', 'SELECT'),
 'authenticated has the explicit SELECT grant required by the audit-log route'
);

set local role authenticated;
select set_config('request.jwt.claim.sub','b1111111-1111-4111-8111-111111111111',true);
select is(
 (select count(*)::int from public.collaboration_access_logs),
 1,
 'RSBUILD owner can read collaboration access logs'
);
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','b2222222-2222-4222-8222-222222222222',true);
select is(
 (select count(*)::int from public.collaboration_access_logs),
 0,
 'RSBUILD operator cannot read restricted collaboration access logs'
);
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','b3333333-3333-4333-8333-333333333333',true);
select is(
 (select count(*)::int from public.collaboration_access_logs),
 0,
 'client organization viewer cannot read collaboration access logs even with an organization grant'
);
reset role;

select * from finish();
rollback;
