begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(7);

-- Em banco novo sem a organização rsbuild, a migration é no-op e a rota da
-- mãe segue fail-closed. Onde a mãe existe, o grant precisa ser exatamente
-- o escopo mínimo de governança.
select ok(
  not exists (select 1 from public.organizations where slug = 'rsbuild')
  or exists (
    select 1
    from public.agent_organization_grants g
    join public.agents a on a.id = g.agent_id
    join public.organizations o on o.id = g.organization_id
    where a.slug = 'rubi' and o.slug = 'rsbuild'
  ),
  'mother grant exists when the RSBUILD organization exists'
);

select ok(
  not exists (
    select 1
    from public.agent_organization_grants g
    join public.agents a on a.id = g.agent_id
    join public.organizations o on o.id = g.organization_id
    where a.slug = 'rubi' and o.slug = 'rsbuild'
      and g.capabilities is distinct from '["generate_executive_memo","ler_acessos_auditoria"]'::jsonb
  ),
  'mother grant has only read-only governance capabilities'
);

select ok(
  not exists (
    select 1
    from public.agent_organization_grants g
    join public.agents a on a.id = g.agent_id
    join public.organizations o on o.id = g.organization_id
    where a.slug = 'rubi' and o.slug = 'rsbuild'
      and (
        g.status <> 'active'
        or g.access_mode <> 'contractual'
        or g.entitled_environments is distinct from array['production']::text[]
      )
  ),
  'mother grant is active, contractual and production-only'
);

select ok(
  not exists (
    select 1
    from public.agent_organization_grants g
    join public.agents a on a.id = g.agent_id
    join public.organizations o on o.id = g.organization_id
    where a.slug = 'rubi' and o.slug = 'rsbuild'
      and g.daily_token_budget is distinct from 200000
  ),
  'mother grant keeps the existing Rubi daily budget'
);

select ok(
  not exists (
    select 1
    from public.agent_organization_grants g
    join public.agents a on a.id = g.agent_id
    join public.organizations o on o.id = g.organization_id
    where a.slug = 'rubi' and o.slug = 'rsbuild'
      and (g.expires_at is null or g.expires_at <= now())
  ),
  'mother grant has a future expiry'
);

select ok(
  (
    select count(*) <= 1
    from public.agent_organization_grants g
    join public.agents a on a.id = g.agent_id
    join public.organizations o on o.id = g.organization_id
    where a.slug = 'rubi' and o.slug = 'rsbuild'
  ),
  'mother grant is not duplicated'
);

select ok(
  not exists (select 1 from public.organizations where slug = 'rsbuild')
  or exists (
    select 1
    from public.audit_events e
    join public.organizations o on o.id = e.organization_id
    where o.slug = 'rsbuild'
      and e.event_type = 'rubi.mother.grant.configured'
      and e.metadata->>'executes' = 'false'
  ),
  'mother grant configuration is audited as non-executing'
);

select * from finish();
rollback;
