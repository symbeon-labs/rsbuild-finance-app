begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(25);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','00000000-0000-0000-0000-000000000000','authenticated','authenticated','portfolio-rs@test.invalid','',now(),now(),now()),
 ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','00000000-0000-0000-0000-000000000000','authenticated','authenticated','portfolio-mundo@test.invalid','',now(),now(),now()),
 ('ffffffff-ffff-4fff-8fff-ffffffffffff','00000000-0000-0000-0000-000000000000','authenticated','authenticated','portfolio-hub@test.invalid','',now(),now(),now()),
 ('99999999-9999-4999-8999-999999999999','00000000-0000-0000-0000-000000000000','authenticated','authenticated','portfolio-noaccess@test.invalid','',now(),now(),now())
on conflict (id) do nothing;

insert into public.organizations (id,legal_name,display_name,slug)
values
 ('0269fe05-0990-41a8-a28c-2919691eaf0f','RSBUILD Inovação Ltda','RSBUILD Inovação','rsbuild'),
 ('c5356414-adce-4fdc-941b-15cfe26b991e','Mundo do Sabor Ltda','Mundo do Sabor','mundo_sabor'),
 ('ff3cdab7-3b25-4ea7-aabf-5ae4f9cd9a76','Hub Açaí Ltda','Hub Açaí','hub_acai'),
 ('44444444-4444-4444-8444-444444444444','No Access Ltda','No Access','no_access')
on conflict (id) do nothing;

insert into public.organization_memberships (organization_id,user_id,role)
values
 ('0269fe05-0990-41a8-a28c-2919691eaf0f','dddddddd-dddd-4ddd-8ddd-dddddddddddd','owner'),
 ('c5356414-adce-4fdc-941b-15cfe26b991e','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','viewer'),
 ('ff3cdab7-3b25-4ea7-aabf-5ae4f9cd9a76','ffffffff-ffff-4fff-8fff-ffffffffffff','viewer'),
 ('44444444-4444-4444-8444-444444444444','99999999-9999-4999-8999-999999999999','viewer')
on conflict do nothing;

insert into public.projects (
  managing_organization_id, client_organization_id, client_display_name,
  project_key, name, description, status
)
select rs.id, client.id, client.display_name, seed.project_key, seed.name, 'RLS test', 'planning'
from public.organizations rs
cross join (values
 ('rls-mundo-sabor','mundo_sabor','Projeto teste Mundo do Sabor'),
 ('rls-hub-acai','hub_acai','Projeto teste Hub Açaí')
) as seed(project_key,client_slug,name)
join public.organizations client on client.slug=seed.client_slug
where rs.slug='rsbuild'
on conflict (managing_organization_id,client_organization_id,project_key) do nothing;

insert into public.project_organization_access (
  project_id,managing_organization_id,client_organization_id,access_level
)
select id,managing_organization_id,client_organization_id,'viewer'
from public.projects where project_key in ('rls-mundo-sabor','rls-hub-acai')
on conflict (project_id,client_organization_id) do nothing;

insert into public.project_sprints (project_id,sprint_number,title,objective)
select id,1,'Sprint RLS','Validar o isolamento do portfólio'
from public.projects where project_key in ('rls-mundo-sabor','rls-hub-acai')
on conflict (project_id,sprint_number) do nothing;

insert into public.project_tasks (project_id,sprint_id,title)
select s.project_id,s.id,'Atividade de validação'
from public.project_sprints s
join public.projects p on p.id=s.project_id
where p.project_key in ('rls-mundo-sabor','rls-hub-acai')
on conflict do nothing;

insert into public.project_dependencies (project_id,title,dependency_type)
select id,'Insumo de teste','client_input'
from public.projects where project_key in ('rls-mundo-sabor','rls-hub-acai');

insert into public.project_deliverables (project_id,sprint_id,title)
select p.id,s.id,'Entregável RLS'
from public.projects p join public.project_sprints s on s.project_id=p.id
where p.project_key in ('rls-mundo-sabor','rls-hub-acai');

-- RSBUILD manages and sees both client projects.
set local role authenticated;
select set_config('request.jwt.claim.sub','dddddddd-dddd-4ddd-8ddd-dddddddddddd',true);
select is((select count(*)::int from public.projects where project_key like 'rls-%'),2,'RSBUILD owner sees both managed test projects');
select is((select count(*)::int from public.project_organization_access pa join public.projects p on p.id=pa.project_id where p.project_key like 'rls-%'),2,'RSBUILD owner sees both organization-level grants');
select is((select count(*)::int from public.project_sprints s join public.projects p on p.id=s.project_id where p.project_key like 'rls-%'),2,'RSBUILD owner sees sprints from both projects');
select is((select count(*)::int from public.project_dependencies d join public.projects p on p.id=d.project_id where p.project_key like 'rls-%'),2,'RSBUILD owner sees dependencies from both projects');
select is((select count(*)::int from public.project_deliverables d join public.projects p on p.id=d.project_id where p.project_key like 'rls-%'),2,'RSBUILD owner sees deliverables from both projects');
select lives_ok($sql$insert into public.project_deliverables (project_id,title) select id,'Deliverable created by RSBUILD' from public.projects where project_key='rls-mundo-sabor'$sql$,'RSBUILD owner can register a deliverable');
select lives_ok($sql$insert into public.project_sprints (project_id,sprint_number,title) select id,2,'Sprint criada pela RSBUILD' from public.projects where project_key='rls-mundo-sabor'$sql$,'RSBUILD owner can create a sprint');
select lives_ok($sql$update public.project_sprints set status='active' where project_id=(select id from public.projects where project_key='rls-mundo-sabor') and sprint_number=1$sql$,'RSBUILD owner can update sprint status');
reset role;

-- Client organizations cannot read full project rows or nested operational/commercial data.
set local role authenticated;
select set_config('request.jwt.claim.sub','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',true);
select is((select count(*)::int from public.projects where project_key like 'rls-%'),0,'Mundo do Sabor cannot read full project rows');
select is((select count(*)::int from public.project_organization_access),0,'Mundo do Sabor cannot read internal project grants');
select is((select count(*)::int from public.project_sprints),0,'Mundo do Sabor cannot read project sprints directly');
select is((select count(*)::int from public.project_tasks),0,'Mundo do Sabor cannot read project tasks directly');
select is((select count(*)::int from public.project_dependencies),0,'Mundo do Sabor cannot read project dependencies directly');
select is((select count(*)::int from public.project_deliverables),0,'Mundo do Sabor cannot read project deliverables directly');
reset role;

-- Hub Açaí is subject to the same internal-only portfolio boundary.
set local role authenticated;
select set_config('request.jwt.claim.sub','ffffffff-ffff-4fff-8fff-ffffffffffff',true);
select is((select count(*)::int from public.projects where project_key like 'rls-%'),0,'Hub Açaí cannot read full project rows');
select is((select count(*)::int from public.project_organization_access),0,'Hub Açaí cannot read internal project grants');
select is((select count(*)::int from public.project_sprints),0,'Hub Açaí cannot read project sprints directly');
select is((select count(*)::int from public.project_tasks),0,'Hub Açaí cannot read project tasks directly');
select is((select count(*)::int from public.project_dependencies),0,'Hub Açaí cannot read project dependencies directly');
select is((select count(*)::int from public.project_deliverables),0,'Hub Açaí cannot read project deliverables directly');
reset role;

-- An organization without a project grant sees nothing.
set local role authenticated;
select set_config('request.jwt.claim.sub','99999999-9999-4999-8999-999999999999',true);
select is((select count(*)::int from public.projects where project_key like 'rls-%'),0,'unassigned organization sees no projects');
select is((select count(*)::int from public.project_sprints),0,'unassigned organization sees no sprints');
select is((select count(*)::int from public.project_tasks),0,'unassigned organization sees no tasks');
select is((select count(*)::int from public.project_dependencies),0,'unassigned organization sees no dependencies');
select is((select count(*)::int from public.project_deliverables),0,'unassigned organization sees no deliverables');
reset role;

select * from finish();
rollback;
