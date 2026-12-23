-- Rubi no WhatsApp — fundação governada (MVP QA: leitura + OFX/foto).
-- Cadastro pelo próprio cliente: owner/admin do workspace cadastra, edita e
-- revoga os telefones da sua empresa; o número só libera dado após opt-in
-- (código enviado na primeira mensagem). RSBUILD governança vê agregados e
-- pode suspender via API governada, sem conversa crua do cliente.
-- Gate QA nesta fatia: identidade só nasce em organização QA — produção
-- recusa no banco até homologação e decisão de promoção.

create table if not exists public.rubi_whatsapp_identities (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid,
  display_name text not null check (char_length(trim(display_name)) between 2 and 80),
  phone_e164 text not null check (phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  role text not null check (role in ('owner', 'admin', 'operator', 'viewer')),
  scopes text[] not null default array['estado_dia', 'titulo', 'documento']::text[]
    check (scopes <@ array['estado_dia', 'titulo', 'documento', 'propostas', 'entrada_documento', 'auditoria_diaria']::text[]),
  status text not null default 'pending_optin'
    check (status in ('pending_optin', 'active', 'suspended', 'revoked')),
  optin_code_hash text,
  optin_expires_at timestamptz,
  opt_in_at timestamptz,
  suspended_at timestamptz,
  suspended_by uuid,
  revoked_at timestamptz,
  revoked_by uuid,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Um telefone vigente por vez: revogar libera o número para novo vínculo.
create unique index if not exists rubi_whatsapp_identities_phone_active_idx
  on public.rubi_whatsapp_identities (phone_e164)
  where status <> 'revoked';

create index if not exists rubi_whatsapp_identities_org_idx
  on public.rubi_whatsapp_identities (organization_id, status);

create table if not exists public.rubi_whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  wa_message_id text not null unique,
  organization_id uuid references public.organizations(id) on delete set null,
  identity_id uuid references public.rubi_whatsapp_identities(id) on delete set null,
  direction text not null default 'inbound' check (direction in ('inbound', 'outbound')),
  kind text not null check (kind in ('text', 'document', 'image', 'audio', 'other')),
  intent text,
  status text not null check (status in (
    'received', 'answered', 'refused_unknown', 'refused_revoked',
    'refused_environment', 'refused_optin', 'archived', 'duplicate', 'failed'
  )),
  created_at timestamptz not null default now()
);

create index if not exists rubi_whatsapp_messages_org_idx
  on public.rubi_whatsapp_messages (organization_id, created_at desc);

alter table public.rubi_whatsapp_identities enable row level security;
alter table public.rubi_whatsapp_messages enable row level security;

revoke all on public.rubi_whatsapp_identities from anon;
revoke all on public.rubi_whatsapp_messages from anon, authenticated;
grant select, insert, update on public.rubi_whatsapp_identities to authenticated;

-- RLS por organização: só owner/admin do próprio workspace gerencia os
-- telefones da sua empresa. Mensagens: nenhuma policy (só service_role).
drop policy if exists "Workspace owners manage whatsapp identities" on public.rubi_whatsapp_identities;
create policy "Workspace owners manage whatsapp identities"
  on public.rubi_whatsapp_identities for all to authenticated
  using (exists (
    select 1 from public.organization_memberships m
    where m.organization_id = rubi_whatsapp_identities.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ))
  with check (exists (
    select 1 from public.organization_memberships m
    where m.organization_id = rubi_whatsapp_identities.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ));

-- Gate QA: slug QA prevalece sobre execution_environment legado, mesma
-- régua do fluxo de inteligência operacional.
create or replace function public.rubi_whatsapp_assert_qa_organization()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_slug text;
  v_env text;
begin
  select slug, execution_environment into v_slug, v_env
  from public.organizations where id = new.organization_id;
  if v_slug is null then
    raise exception 'whatsapp_organization_not_found';
  end if;
  if v_slug like '%\_qa' escape '\' or v_slug like 'rsbuild\_qa\_%' escape '\' then
    return new;
  end if;
  if coalesce(v_env, '') <> 'qa' then
    raise exception 'whatsapp_qa_only';
  end if;
  return new;
end;
$$;

drop trigger if exists rubi_whatsapp_identities_qa_gate on public.rubi_whatsapp_identities;
create trigger rubi_whatsapp_identities_qa_gate
  before insert or update of organization_id on public.rubi_whatsapp_identities
  for each row execute function public.rubi_whatsapp_assert_qa_organization();

revoke all on function public.rubi_whatsapp_assert_qa_organization() from public, anon, authenticated;

-- Auditoria diária determinística por workspace: horário local configurável
-- (padrão manhã America/Bahia), dedupe por dia no evento de auditoria.
create table if not exists public.rubi_whatsapp_daily_audit_config (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  enabled boolean not null default true,
  local_time time not null default '09:30',
  timezone text not null default 'America/Bahia',
  updated_by uuid,
  updated_at timestamptz not null default now()
);

alter table public.rubi_whatsapp_daily_audit_config enable row level security;
revoke all on public.rubi_whatsapp_daily_audit_config from anon;
grant select, insert, update on public.rubi_whatsapp_daily_audit_config to authenticated;

drop policy if exists "Workspace owners manage whatsapp daily audit" on public.rubi_whatsapp_daily_audit_config;
create policy "Workspace owners manage whatsapp daily audit"
  on public.rubi_whatsapp_daily_audit_config for all to authenticated
  using (exists (
    select 1 from public.organization_memberships m
    where m.organization_id = rubi_whatsapp_daily_audit_config.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ))
  with check (exists (
    select 1 from public.organization_memberships m
    where m.organization_id = rubi_whatsapp_daily_audit_config.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ));

drop trigger if exists rubi_whatsapp_daily_audit_qa_gate on public.rubi_whatsapp_daily_audit_config;
create trigger rubi_whatsapp_daily_audit_qa_gate
  before insert or update of organization_id on public.rubi_whatsapp_daily_audit_config
  for each row execute function public.rubi_whatsapp_assert_qa_organization();
