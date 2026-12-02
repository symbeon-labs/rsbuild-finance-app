begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(10);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
 ('a8111111-1111-4111-8111-111111111111','00000000-0000-0000-0000-000000000000','authenticated','authenticated','inviter@test.invalid','',now(),now(),now()),
 ('a8222222-2222-4222-8222-222222222222','00000000-0000-0000-0000-000000000000','authenticated','authenticated','invitee@test.invalid','',now(),now(),now()),
 ('a8333333-3333-4333-8333-333333333333','00000000-0000-0000-0000-000000000000','authenticated','authenticated','other@test.invalid','',now(),now(),now()),
 ('a8777777-7777-4777-8777-777777777777','00000000-0000-0000-0000-000000000000','authenticated','authenticated','existing-member@test.invalid','',now(),now(),now())
on conflict (id) do nothing;

insert into public.organizations (id, legal_name, display_name, slug)
values ('a8444444-4444-4444-8444-444444444444','Invite Tenant Ltda','Invite Tenant','invite_tenant')
on conflict (id) do nothing;

insert into public.organization_memberships (organization_id,user_id,role)
values
 ('a8444444-4444-4444-8444-444444444444','a8111111-1111-4111-8111-111111111111','owner'),
 ('a8444444-4444-4444-8444-444444444444','a8777777-7777-4777-8777-777777777777','viewer')
on conflict do nothing;

insert into public.organization_invitations
  (id, organization_id, email, role, invited_by, invited_user_id, status, expires_at)
values
 ('a8555555-5555-4555-8555-555555555555','a8444444-4444-4444-8444-444444444444','invitee@test.invalid','operator','a8111111-1111-4111-8111-111111111111','a8222222-2222-4222-8222-222222222222','sent',now() + interval '2 days'),
 ('a8666666-6666-4666-8666-666666666666','a8444444-4444-4444-8444-444444444444','other@test.invalid','viewer','a8111111-1111-4111-8111-111111111111','a8333333-3333-4333-8333-333333333333','sent',now() + interval '2 days'),
 ('a8888888-8888-4888-8888-888888888888','a8444444-4444-4444-8444-444444444444','existing-member@test.invalid','admin','a8111111-1111-4111-8111-111111111111','a8777777-7777-4777-8777-777777777777','sent',now() + interval '2 days');

select ok(
  has_function_privilege('authenticated','public.accept_organization_invitation(uuid)','EXECUTE')
  and not has_function_privilege('anon','public.accept_organization_invitation(uuid)','EXECUTE'),
  'only authenticated users can execute invitation acceptance'
);

set local role authenticated;
select set_config('request.jwt.claim.sub','a8333333-3333-4333-8333-333333333333',true);
select throws_ok(
  $sql$select public.accept_organization_invitation('a8555555-5555-4555-8555-555555555555')$sql$,
  'P0002', 'invitation_not_found', 'a different email identity cannot accept this invitation'
);
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','a8222222-2222-4222-8222-222222222222',true);
select lives_ok(
  $sql$select public.accept_organization_invitation('a8555555-5555-4555-8555-555555555555')$sql$,
  'verified invited identity can accept the pending invitation'
);
reset role;

select is(
  (select role::text from public.organization_memberships
   where organization_id='a8444444-4444-4444-8444-444444444444'
     and user_id='a8222222-2222-4222-8222-222222222222'),
  'operator', 'acceptance provisions the invited organization and requested role'
);
select is(
  (select status from public.organization_invitations where id='a8555555-5555-4555-8555-555555555555'),
  'accepted', 'acceptance transitions invitation status to accepted'
);
select is(
  (select accepted_by from public.organization_invitations where id='a8555555-5555-4555-8555-555555555555'),
  'a8222222-2222-4222-8222-222222222222'::uuid, 'acceptance records the accepting identity'
);

set local role authenticated;
select set_config('request.jwt.claim.sub','a8222222-2222-4222-8222-222222222222',true);
select throws_ok(
  $sql$select public.accept_organization_invitation('a8555555-5555-4555-8555-555555555555')$sql$,
  '22023', 'invitation_not_pending', 'an accepted invitation cannot be replayed'
);

reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','a8333333-3333-4333-8333-333333333333',true);
select is(
  (select count(*)::int from public.organization_invitations
   where organization_id='a8444444-4444-4444-8444-444444444444'),
  0, 'a user without membership cannot read another organization invitations'
);
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','a8777777-7777-4777-8777-777777777777',true);
select lives_ok(
  $sql$select public.accept_organization_invitation('a8888888-8888-4888-8888-888888888888')$sql$,
  'an existing member can close a valid invitation without a new grant'
);
reset role;
select is(
  (select role::text from public.organization_memberships
   where organization_id='a8444444-4444-4444-8444-444444444444'
     and user_id='a8777777-7777-4777-8777-777777777777'),
  'viewer', 'accepting an admin invitation never changes an existing viewer role'
);

select * from finish();
rollback;
