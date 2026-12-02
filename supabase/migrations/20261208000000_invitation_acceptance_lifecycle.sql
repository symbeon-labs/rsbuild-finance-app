-- Invitation acceptance is an explicit, authenticated, atomic membership transition.
alter table public.organization_invitations
  add column if not exists expires_at timestamptz not null default (now() + interval '7 days'),
  add column if not exists accepted_at timestamptz,
  add column if not exists accepted_by uuid references auth.users(id),
  add column if not exists revoked_at timestamptz;

alter table public.organization_invitations
  drop constraint if exists organization_invitations_status_check;
alter table public.organization_invitations
  add constraint organization_invitations_status_check
  check (status in ('pending','sent','accepted','revoked','expired','failed'));

create index if not exists organization_invitations_pending_email_idx
  on public.organization_invitations (lower(email), expires_at)
  where status in ('pending','sent');

create or replace function public.accept_organization_invitation(p_invitation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_confirmed_at timestamptz;
  v_invitation public.organization_invitations%rowtype;
  v_existing_role public.rsbuild_member_role;
  v_effective_role public.rsbuild_member_role;
begin
  if v_uid is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select lower(u.email), u.email_confirmed_at
    into v_email, v_confirmed_at
  from auth.users u where u.id = v_uid;

  if v_email is null or v_confirmed_at is null then
    raise exception 'verified_email_required' using errcode = '42501';
  end if;

  select * into v_invitation
  from public.organization_invitations i
  where i.id = p_invitation_id
  for update;

  if not found
    or lower(v_invitation.email) <> v_email
    or (v_invitation.invited_user_id is not null and v_invitation.invited_user_id <> v_uid) then
    raise exception 'invitation_not_found' using errcode = 'P0002';
  end if;

  if v_invitation.status not in ('pending','sent') then
    raise exception 'invitation_not_pending' using errcode = '22023';
  end if;

  if v_invitation.expires_at <= now() then
    raise exception 'invitation_expired' using errcode = '22023';
  end if;

  select m.role into v_existing_role
  from public.organization_memberships m
  where m.organization_id = v_invitation.organization_id
    and m.user_id = v_uid;

  -- Existing memberships are immutable through the invitation flow.
  -- An invitation must never rewrite an established role or access grant.
  if v_existing_role is not null then
    v_effective_role := v_existing_role;
  else
    insert into public.organization_memberships (organization_id, user_id, role)
    values (v_invitation.organization_id, v_uid, v_invitation.role)
    on conflict (organization_id, user_id) do nothing;

    -- Handle a concurrent membership grant without overwriting its role.
    select m.role into v_effective_role
    from public.organization_memberships m
    where m.organization_id = v_invitation.organization_id
      and m.user_id = v_uid;

    if v_effective_role is null then
      raise exception 'membership_provisioning_failed' using errcode = '40001';
    end if;
  end if;

  update public.organization_invitations
  set status = 'accepted',
      invited_user_id = v_uid,
      accepted_by = v_uid,
      accepted_at = now()
  where id = v_invitation.id;

  return jsonb_build_object(
    'ok', true,
    'organization_id', v_invitation.organization_id,
    'role', v_effective_role,
    'membership_preserved', v_existing_role is not null
  );
end;
$$;

revoke all on function public.accept_organization_invitation(uuid) from public, anon;
grant execute on function public.accept_organization_invitation(uuid) to authenticated;
