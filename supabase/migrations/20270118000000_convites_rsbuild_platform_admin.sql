-- Convites do workspace RSBUILD: só Platform Admin convida, revoga e lê.
--
-- Decisão de JX em 2026-12-30: fechar a porta dos convites. Um admin do
-- workspace `rsbuild` (sem ser Platform Admin) podia convidar viewer/operator
-- para dentro do workspace RSBUILD pela rota de convites; quem aceita passa
-- da porta do portfólio Projetos & Sprints. Organizações cliente mantêm o
-- fluxo atual: owner/admin convida na própria empresa.
--
-- A rota escreve com service role, então policy de RLS sozinha não fecha a
-- porta. O guarda é um trigger que olha QUEM convidou/revogou, gravado na
-- própria linha (invited_by / revoked_by): para a organização `rsbuild`,
-- os dois precisam ser Platform Admin ativo, venha a escrita da rota, do
-- PostgREST ou de SQL. O aceite também recusa convite do `rsbuild` criado
-- por quem não é Platform Admin (legado ou forjado). Idempotente.

alter table public.organization_invitations
  add column if not exists revoked_by uuid references auth.users(id);

comment on column public.organization_invitations.revoked_by is
  'Quem revogou o convite. No workspace RSBUILD precisa ser Platform Admin ativo (trigger de guarda).';

create or replace function app_private.is_active_platform_administrator(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (
    select 1
    from public.platform_administrators pa
    where pa.user_id = target_user_id
      and pa.revoked_at is null
  );
$function$;

create or replace function app_private.is_rsbuild_organization(target_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select exists (
    select 1
    from public.organizations o
    where o.id = target_organization_id
      and o.slug = 'rsbuild'
  );
$function$;

create or replace function app_private.guard_rsbuild_organization_invitation()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if not app_private.is_rsbuild_organization(coalesce(new.organization_id, old.organization_id)) then
    return coalesce(new, old);
  end if;

  if tg_op = 'DELETE' then
    if not app_private.is_active_platform_administrator((select auth.uid())) then
      raise exception 'rsbuild_invitation_platform_admin_required' using errcode = '42501';
    end if;
    return old;
  end if;

  -- Criar ou reativar convite do workspace RSBUILD: quem convida precisa
  -- ser Platform Admin ativo. Vale também para a escrita via service role.
  if not app_private.is_active_platform_administrator(new.invited_by) then
    raise exception 'rsbuild_invitation_platform_admin_required' using errcode = '42501';
  end if;

  -- Revogar idem: quem revoga fica gravado em revoked_by e precisa ser
  -- Platform Admin ativo. Sem revoked_by, a revogação não passa.
  if tg_op = 'UPDATE'
     and old.status <> 'revoked'
     and new.status = 'revoked'
     and not app_private.is_active_platform_administrator(new.revoked_by) then
    raise exception 'rsbuild_invitation_platform_admin_required' using errcode = '42501';
  end if;

  return new;
end;
$function$;

drop trigger if exists guard_rsbuild_organization_invitation
  on public.organization_invitations;
create trigger guard_rsbuild_organization_invitation
  before insert or update or delete on public.organization_invitations
  for each row
  execute function app_private.guard_rsbuild_organization_invitation();

-- Aceite: convite do workspace RSBUILD só vale se foi criado por Platform
-- Admin ativo. Fecha legado/forjado mesmo que a linha exista.
create or replace function public.accept_organization_invitation(p_invitation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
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

  if app_private.is_rsbuild_organization(v_invitation.organization_id)
     and not app_private.is_active_platform_administrator(v_invitation.invited_by) then
    raise exception 'rsbuild_invitation_platform_admin_required' using errcode = '42501';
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
$function$;

-- Leitura direta: convites do workspace RSBUILD só para Platform Admin;
-- organizações cliente seguem owner/admin da própria empresa.
grant usage on schema app_private to authenticated;
grant execute on function app_private.is_rsbuild_organization(uuid) to authenticated;

drop policy if exists "organization admins read invitations"
  on public.organization_invitations;
create policy "organization admins read invitations"
  on public.organization_invitations
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.organization_memberships m
      where m.organization_id = organization_invitations.organization_id
        and m.user_id = (select auth.uid())
        and m.role = any (array['owner'::public.rsbuild_member_role, 'admin'::public.rsbuild_member_role])
    )
    and (
      not app_private.is_rsbuild_organization(organization_invitations.organization_id)
      or public.is_platform_administrator()
    )
  );
