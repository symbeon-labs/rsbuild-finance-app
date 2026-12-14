-- Comparação só de leitura entre o workspace QA e o operacional do mesmo cliente.
--
-- Par: slug que termina em _qa contra o mesmo slug sem o sufixo.
--   mundo_sabor_qa  <->  mundo_sabor
--   hub_acai_qa     <->  hub_acai
-- Faixas *_qa_* (alpha/beta) não entram neste par.
--
-- Não promove nada. Não há INSERT, UPDATE, DELETE, TRUNCATE nem DDL.
-- Não seleciona app_key, app_secret_encrypted nem configuration em claro.
-- Rode com um papel autorizado. O resultado mostra documento de contraparte;
-- não cole esse resultado em canal aberto.
--
-- Evidência que este arquivo procura: as duas organizações são linhas
-- distintas no mesmo banco. Licença, conta, cadastro e mapeamento não se copiam.

-- 1. Pares encontrados e workspaces sem par.
with orgs as (
  select id, slug, display_name, status
  from public.organizations
),
qa as (
  select * from orgs where slug ~ '_qa$'
),
paired as (
  select
    qa.id as qa_id,
    qa.slug as qa_slug,
    qa.status as qa_status,
    op.id as operational_id,
    op.slug as operational_slug,
    op.status as operational_status
  from qa
  left join orgs op on op.slug = regexp_replace(qa.slug, '_qa$', '')
)
select
  qa_slug,
  operational_slug,
  qa_status,
  operational_status,
  case when operational_id is null then 'sem operacional' else 'par' end as pair_state
from paired
order by qa_slug;

-- 2. Operacionais sem workspace QA correspondente.
select o.slug as operational_without_qa, o.status
from public.organizations o
where o.slug !~ '_qa$'
  and not exists (
    select 1 from public.organizations qa where qa.slug = o.slug || '_qa'
  )
order by o.slug;

-- 3. Licenças. Uma concessão no QA não vale no operacional.
with pairs as (
  select qa.id as qa_id, qa.slug as qa_slug, op.id as operational_id, op.slug as operational_slug
  from public.organizations qa
  join public.organizations op on op.slug = regexp_replace(qa.slug, '_qa$', '')
  where qa.slug ~ '_qa$'
),
keys as (
  select p.qa_slug, p.operational_slug, p.qa_id, p.operational_id, l.capability_key
  from pairs p
  join public.organization_capability_licenses l
    on l.organization_id in (p.qa_id, p.operational_id)
)
select distinct
  k.qa_slug,
  k.operational_slug,
  k.capability_key,
  q.license_status as qa_license_status,
  q.operational_status as qa_operational_status,
  q.entitled_environments as qa_environments,
  o.license_status as operational_license_status,
  o.operational_status as operational_operational_status,
  o.entitled_environments as operational_environments
from keys k
left join public.organization_capability_licenses q
  on q.organization_id = k.qa_id and q.capability_key = k.capability_key
left join public.organization_capability_licenses o
  on o.organization_id = k.operational_id and o.capability_key = k.capability_key
order by k.qa_slug, k.capability_key;

-- 4. Contas bancárias: identidade, sem saldo e sem movimento.
with pairs as (
  select qa.id as qa_id, qa.slug as qa_slug, op.id as operational_id, op.slug as operational_slug
  from public.organizations qa
  join public.organizations op on op.slug = regexp_replace(qa.slug, '_qa$', '')
  where qa.slug ~ '_qa$'
),
keys as (
  select organization_id,
         lower(coalesce(bank_code, '')) || '|' || lower(coalesce(external_reference, '')) || '|' || lower(name) as account_key,
         name, bank_code, external_reference, is_active
  from public.financial_accounts
)
select p.qa_slug, p.operational_slug, 'só no QA' as side, q.name, q.bank_code, q.external_reference, q.is_active
from pairs p
join keys q on q.organization_id = p.qa_id
left join keys o on o.organization_id = p.operational_id and o.account_key = q.account_key
where o.account_key is null
union all
select p.qa_slug, p.operational_slug, 'só no operacional', o.name, o.bank_code, o.external_reference, o.is_active
from pairs p
join keys o on o.organization_id = p.operational_id
left join keys q on q.organization_id = p.qa_id and q.account_key = o.account_key
where q.account_key is null
order by 1, 3, 4;

-- 5. Contrapartes, por documento. Sem documento não entra na comparação de chave.
with pairs as (
  select qa.id as qa_id, qa.slug as qa_slug, op.id as operational_id
  from public.organizations qa
  join public.organizations op on op.slug = regexp_replace(qa.slug, '_qa$', '')
  where qa.slug ~ '_qa$'
)
select p.qa_slug, 'só no QA' as side, q.document, q.legal_name, q.status
from pairs p
join public.organization_relationships q on q.organization_id = p.qa_id and q.document is not null
left join public.organization_relationships o
  on o.organization_id = p.operational_id and o.document = q.document
where o.id is null
union all
select p.qa_slug, 'só no operacional', o.document, o.legal_name, o.status
from pairs p
join public.organization_relationships o on o.organization_id = p.operational_id and o.document is not null
left join public.organization_relationships q
  on q.organization_id = p.qa_id and q.document = o.document
where q.id is null
order by 1, 2, 3;

-- 6. Mapeamento de exportação. O JSON não é impresso; só o formato e o hash.
with pairs as (
  select qa.id as qa_id, qa.slug as qa_slug, op.id as operational_id
  from public.organizations qa
  join public.organizations op on op.slug = regexp_replace(qa.slug, '_qa$', '')
  where qa.slug ~ '_qa$'
),
formats as (
  select p.qa_slug, p.qa_id, p.operational_id, c.erp_format
  from pairs p
  join public.erp_export_configs c on c.organization_id in (p.qa_id, p.operational_id)
)
select distinct
  f.qa_slug,
  f.erp_format,
  q.is_default as qa_is_default,
  md5(q.field_mapping::text) as qa_mapping_md5,
  o.is_default as operational_is_default,
  md5(o.field_mapping::text) as operational_mapping_md5,
  case
    when q.id is null then 'ausente no QA'
    when o.id is null then 'ausente no operacional'
    when md5(q.field_mapping::text) is distinct from md5(o.field_mapping::text) then 'mapeamento diferente'
    else 'igual'
  end as mapping_state
from formats f
left join public.erp_export_configs q
  on q.organization_id = f.qa_id and q.erp_format = f.erp_format
left join public.erp_export_configs o
  on o.organization_id = f.operational_id and o.erp_format = f.erp_format
order by f.qa_slug, f.erp_format;

-- 7. Origens de importação. configuration fica só no hash.
with pairs as (
  select qa.id as qa_id, qa.slug as qa_slug, op.id as operational_id
  from public.organizations qa
  join public.organizations op on op.slug = regexp_replace(qa.slug, '_qa$', '')
  where qa.slug ~ '_qa$'
),
sources as (
  select
    p.qa_slug,
    p.qa_id,
    p.operational_id,
    s.source_type,
    coalesce(s.provider, '') as provider,
    s.display_name
  from pairs p
  join public.data_sources s on s.organization_id in (p.qa_id, p.operational_id)
)
select distinct
  s.qa_slug,
  s.source_type,
  nullif(s.provider, '') as provider,
  s.display_name,
  q.status as qa_status,
  md5(coalesce(q.configuration, '{}'::jsonb)::text) as qa_configuration_md5,
  o.status as operational_status,
  md5(coalesce(o.configuration, '{}'::jsonb)::text) as operational_configuration_md5
from sources s
left join public.data_sources q
  on q.organization_id = s.qa_id
 and q.source_type = s.source_type
 and coalesce(q.provider, '') = s.provider
 and q.display_name = s.display_name
left join public.data_sources o
  on o.organization_id = s.operational_id
 and o.source_type = s.source_type
 and coalesce(o.provider, '') = s.provider
 and o.display_name = s.display_name
order by s.qa_slug, s.source_type, s.display_name;

-- 8. Estado da credencial Omie. Sem chave e sem segredo.
with pairs as (
  select qa.id as qa_id, qa.slug as qa_slug, op.id as operational_id, op.slug as operational_slug
  from public.organizations qa
  join public.organizations op on op.slug = regexp_replace(qa.slug, '_qa$', '')
  where qa.slug ~ '_qa$'
)
select
  p.qa_slug,
  p.operational_slug,
  q.status as qa_status,
  q.app_key_hint as qa_key_hint,
  q.last_verified_at as qa_last_verified_at,
  o.status as operational_status,
  o.app_key_hint as operational_key_hint,
  o.last_verified_at as operational_last_verified_at
from pairs p
left join public.organization_erp_credentials q
  on q.organization_id = p.qa_id and q.provider = 'omie'
left join public.organization_erp_credentials o
  on o.organization_id = p.operational_id and o.provider = 'omie'
order by p.qa_slug;

-- 9. Marca: só presença. O arquivo do banner não é lido.
with pairs as (
  select qa.id as qa_id, qa.slug as qa_slug, op.id as operational_id
  from public.organizations qa
  join public.organizations op on op.slug = regexp_replace(qa.slug, '_qa$', '')
  where qa.slug ~ '_qa$'
)
select
  p.qa_slug,
  (q.organization_id is not null) as qa_has_branding,
  (o.organization_id is not null) as operational_has_branding
from pairs p
left join public.organization_branding q on q.organization_id = p.qa_id
left join public.organization_branding o on o.organization_id = p.operational_id
order by p.qa_slug;
