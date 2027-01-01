begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(26);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
 ('a1111111-1111-4111-8111-111111111111','00000000-0000-0000-0000-000000000000','authenticated','authenticated','grant-rs@test.invalid','',now(),now(),now()),
 ('a2222222-2222-4222-8222-222222222222','00000000-0000-0000-0000-000000000000','authenticated','authenticated','grant-mundo@test.invalid','',now(),now(),now()),
 ('a3333333-3333-4333-8333-333333333333','00000000-0000-0000-0000-000000000000','authenticated','authenticated','grant-noaccess@test.invalid','',now(),now(),now()),
 ('a4444444-4444-4444-8444-444444444444','00000000-0000-0000-0000-000000000000','authenticated','authenticated','grant-operator@test.invalid','',now(),now(),now()),
 ('a5555555-5555-4555-8555-555555555555','00000000-0000-0000-0000-000000000000','authenticated','authenticated','grant-contributor@test.invalid','',now(),now(),now())
on conflict (id) do nothing;

insert into public.organizations (id,legal_name,display_name,slug)
values
 ('0269fe05-0990-41a8-a28c-2919691eaf0f','RSBUILD Grant Ltda','RSBUILD Grant','rsbuild'),
 ('c5356414-adce-4fdc-941b-15cfe26b991e','Mundo Grant Ltda','Mundo Grant','mundo_sabor'),
 ('44444444-4444-4444-8444-444444444444','NoAccess Grant Ltda','NoAccess Grant','no_access')
on conflict (id) do nothing;

insert into public.organization_memberships (organization_id,user_id,role)
values
 ('0269fe05-0990-41a8-a28c-2919691eaf0f','a1111111-1111-4111-8111-111111111111','owner'),
 ('c5356414-adce-4fdc-941b-15cfe26b991e','a2222222-2222-4222-8222-222222222222','viewer'),
 ('44444444-4444-4444-8444-444444444444','a3333333-3333-4333-8333-333333333333','viewer'),
 ('0269fe05-0990-41a8-a28c-2919691eaf0f','a4444444-4444-4444-8444-444444444444','operator'),
 ('0269fe05-0990-41a8-a28c-2919691eaf0f','a5555555-5555-4555-8555-555555555555','operator')
on conflict do nothing;

insert into public.projects (
  id, managing_organization_id, client_organization_id, client_display_name,
  project_key, name, description, status
)
select seed.project_id, rs.id, client.id, client.display_name, seed.project_key, seed.name, 'Grant RLS test', 'planning'
from public.organizations rs
cross join (values
 ('b0000000-0000-4000-8000-000000000001'::uuid,'grant-user-test','Projeto grant individual'),
 ('b0000000-0000-4000-8000-000000000002'::uuid,'grant-org-test','Projeto grant organizacional')
) as seed(project_id,project_key,name)
join public.organizations client on client.slug='mundo_sabor'
where rs.slug='rsbuild'
on conflict (id) do nothing;

-- Contrato aprovado (2026-12-30): leitura = Platform Admin ou concessão
-- (viewer/contributor ou organização cliente); operação = Platform Admin
-- ou concessão contributor. Owner/admin do workspace, sem concessão e
-- sem Platform Admin, não lê nem opera.
insert into public.project_organization_access (project_id,managing_organization_id,client_organization_id,access_level)
select id,managing_organization_id,client_organization_id,'viewer'
from public.projects where project_key='grant-org-test'
on conflict (project_id,client_organization_id) do nothing;

insert into public.project_memberships (project_id,managing_organization_id,user_id,access_level)
select id,managing_organization_id,'a3333333-3333-4333-8333-333333333333','viewer'
from public.projects where project_key='grant-user-test'
on conflict do nothing;

insert into public.project_memberships (project_id,managing_organization_id,user_id,access_level)
select id,managing_organization_id,'a5555555-5555-4555-8555-555555555555','contributor'
from public.projects where project_key='grant-user-test'
on conflict do nothing;

-- RSBUILD operator without a project grant sees nothing.
set local role authenticated;
select set_config('request.jwt.claim.sub','a4444444-4444-4444-8444-444444444444',true);
select is((select count(*)::int from public.projects where project_key like 'grant-%'),0,'RSBUILD operator without project grant sees no project rows');
reset role;

-- Workspace owner without grant or Platform Admin sees and operates nothing;
-- grant-table writes remain backend-only.
set local role authenticated;
select set_config('request.jwt.claim.sub','a1111111-1111-4111-8111-111111111111',true);
select is((select count(*)::int from public.projects where project_key like 'grant-%'),0,'RSBUILD owner without grant or Platform Admin sees no managed projects');
select is((select count(*)::int from public.project_organization_access),0,'RSBUILD owner without grant cannot inspect organization grants');
select ok(not public.can_read_rsbuild_project('b0000000-0000-4000-8000-000000000001'::uuid),'workspace owner alone does not authorize project reads');
select ok(not public.can_operate_rsbuild_project('b0000000-0000-4000-8000-000000000001'::uuid),'workspace owner alone does not authorize project operation');
select ok(has_table_privilege('authenticated','public.project_organization_access','SELECT'),'authenticated retains SELECT privilege for RLS-filtered reads');
select ok(not has_table_privilege('authenticated','public.project_organization_access','INSERT'),'authenticated cannot insert organization grants directly');
select ok(not has_table_privilege('authenticated','public.project_organization_access','UPDATE'),'authenticated cannot update organization grants directly');
select ok(not has_table_privilege('authenticated','public.project_organization_access','DELETE'),'authenticated cannot delete organization grants directly');
select throws_ok($sql$insert into public.project_organization_access (project_id,managing_organization_id,client_organization_id,access_level)
  select id,managing_organization_id,client_organization_id,'viewer' from public.projects where project_key='grant-user-test'$sql$,
  '42501',null,'RSBUILD owner must use trusted backend to create organization grants');
select throws_ok($sql$delete from public.project_organization_access where project_id='b0000000-0000-4000-8000-000000000002'$sql$,
  '42501',null,'RSBUILD owner must use trusted backend to revoke organization grants');
reset role;

-- Client organization grant reads its project and its grant, but never operates.
set local role authenticated;
select set_config('request.jwt.claim.sub','a2222222-2222-4222-8222-222222222222',true);
select is((select count(*)::int from public.projects where project_key like 'grant-%'),1,'client organization grant reads only its granted project');
select is((select count(*)::int from public.project_organization_access),1,'client organization grant reads its own organization grant');
select ok(public.can_read_rsbuild_project('b0000000-0000-4000-8000-000000000002'::uuid),'organization grant authorizes direct project row access');
select ok(not public.can_operate_rsbuild_project('b0000000-0000-4000-8000-000000000002'::uuid),'client membership does not authorize project mutations');
select throws_ok($sql$insert into public.project_organization_access (project_id,managing_organization_id,client_organization_id,access_level)
  values ('b0000000-0000-4000-8000-000000000001','0269fe05-0990-41a8-a28c-2919691eaf0f','c5356414-adce-4fdc-941b-15cfe26b991e','viewer')$sql$,
  '42501',null,'client member cannot create organization grants');
select throws_ok($sql$delete from public.project_organization_access where project_id='b0000000-0000-4000-8000-000000000002'$sql$,
  '42501',null,'client member cannot revoke organization grants');
reset role;

-- Individual viewer grant reads only its project and does not operate.
set local role authenticated;
select set_config('request.jwt.claim.sub','a3333333-3333-4333-8333-333333333333',true);
select is((select count(*)::int from public.projects where project_key like 'grant-%'),1,'individual viewer grant reads only its granted project');
select ok(public.can_read_rsbuild_project('b0000000-0000-4000-8000-000000000001'::uuid),'individual viewer assignment authorizes project read');
select ok(not public.can_operate_rsbuild_project('b0000000-0000-4000-8000-000000000001'::uuid),'individual viewer assignment does not grant project operation');
reset role;

-- RSBUILD operator needs an explicit contributor assignment to mutate a project.
set local role authenticated;
select set_config('request.jwt.claim.sub','a4444444-4444-4444-8444-444444444444',true);
select ok(not public.can_operate_rsbuild_project('b0000000-0000-4000-8000-000000000001'::uuid),'RSBUILD operator without project grant cannot operate the project');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','a5555555-5555-4555-8555-555555555555',true);
select ok(public.can_operate_rsbuild_project('b0000000-0000-4000-8000-000000000001'::uuid),'RSBUILD operator with explicit contributor grant can operate the project');
reset role;

-- An unassigned user cannot inspect organization grants.
set local role authenticated;
select set_config('request.jwt.claim.sub','a4444444-4444-4444-8444-444444444444',true);
select is((select count(*)::int from public.project_organization_access),0,'unassigned user cannot inspect organization grant records');
reset role;

-- Platform Admin reads and operates every project without a grant.
insert into public.platform_administrators (user_id, granted_by, reason)
values ('a1111111-1111-4111-8111-111111111111','a1111111-1111-4111-8111-111111111111','pgTAP fixture')
on conflict (user_id) do update set revoked_at = null, revoked_by = null;

set local role authenticated;
select set_config('request.jwt.claim.sub','a1111111-1111-4111-8111-111111111111',true);
select is((select count(*)::int from public.projects where project_key like 'grant-%'),2,'Platform Admin sees both managed projects');
select is((select count(*)::int from public.project_organization_access),1,'Platform Admin can inspect organization grants');
select ok(public.can_operate_rsbuild_project('b0000000-0000-4000-8000-000000000001'::uuid),'Platform Admin can operate the project');
reset role;

select * from finish();
rollback;
