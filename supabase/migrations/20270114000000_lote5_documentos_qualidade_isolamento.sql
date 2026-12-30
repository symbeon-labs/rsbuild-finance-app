-- Lote 5/5 da auditoria de regras 2026-12-28 — documentos, qualidade de
-- extração e isolamento fino.
--
-- 1) Banco da pasta persistido no documento (resto além do #459): leitura
--    nunca re-deriva do nome do arquivo; não mapeado é estado sinalizado,
--    sem pasta "Outros" fantasma.
-- 2) Importação de extrato sem conta mapeada é recusada no servidor (RPC):
--    conta nunca é inventada na importação.
-- 3) Qualidade Omie imposta no banco: placeholder/código cru não persiste
--    como nome final, categoria ausente/inventada/crua vira null sinalizado,
--    lixo numérico (0 sem fonte em juros/multa/desconto/códigos) vira null.
-- 4) Config da régua por organização no servidor (fachada do lote 4 segue
--    congelada; só include_settled_titles é personalizável).

-- =====================================================================
-- 1) organization_documents: banco da pasta persistido
-- =====================================================================
alter table public.organization_documents
  add column if not exists bank_folder text,
  add column if not exists bank_account_id uuid references public.financial_accounts(id) on delete set null,
  add column if not exists bank_mapping_status text
    check (bank_mapping_status in ('mapped', 'unmapped'));

create index if not exists organization_documents_org_bank_idx
  on public.organization_documents (organization_id, bank_mapping_status, bank_folder);

-- Backfill só por vínculo provado: hash do documento = hash do lote
-- importado, conta dos movimentos do lote. Nome do arquivo nunca decide.
update public.organization_documents d
set bank_account_id = resolved.account_id,
    bank_folder = resolved.institution,
    bank_mapping_status = 'mapped'
from (
  select distinct on (d2.id) d2.id as document_id, fr.account_id, fa.institution
  from public.organization_documents d2
  join public.import_batches b
    on b.organization_id = d2.organization_id and b.file_sha256 = d2.file_sha256
  join public.financial_records fr
    on fr.organization_id = d2.organization_id
   and fr.import_batch_id = b.id
   and fr.account_id is not null
  join public.financial_accounts fa on fa.id = fr.account_id
  order by d2.id, fr.transaction_date
) resolved
where d.id = resolved.document_id
  and d.bank_mapping_status is null;

-- Extrato arquivado sem vínculo provado: não mapeado sinalizado.
update public.organization_documents
set bank_mapping_status = 'unmapped'
where financial_document_role = 'bank_statement'
  and bank_mapping_status is null;

-- Trigger: quem arquiva extrato sem declarar banco (rota de importação,
-- WhatsApp) ganha o vínculo provado por hash ou o estado não mapeado.
-- Nunca deriva do nome do arquivo, nunca inventa pasta.
create or replace function public.resolve_document_bank_folder()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_account_id uuid;
  v_institution text;
begin
  if new.financial_document_role = 'bank_statement' and new.bank_mapping_status is null then
    select fr.account_id, fa.institution
      into v_account_id, v_institution
    from public.import_batches b
    join public.financial_records fr
      on fr.organization_id = new.organization_id
     and fr.import_batch_id = b.id
     and fr.account_id is not null
    join public.financial_accounts fa on fa.id = fr.account_id
    where b.organization_id = new.organization_id
      and b.file_sha256 = new.file_sha256
    order by fr.transaction_date
    limit 1;
    if v_account_id is not null then
      new.bank_account_id := coalesce(new.bank_account_id, v_account_id);
      new.bank_folder := coalesce(new.bank_folder, v_institution);
      new.bank_mapping_status := 'mapped';
    else
      new.bank_mapping_status := 'unmapped';
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists organization_documents_resolve_bank on public.organization_documents;
create trigger organization_documents_resolve_bank
  before insert on public.organization_documents
  for each row execute function public.resolve_document_bank_folder();

-- =====================================================================
-- 2) Importação sem conta mapeada: recusa no RPC, conta nunca inventada
--    (mesma função de 20261120110000, sem o auto-cadastro de conta e com
--    recusa nomeada quando nenhuma conta mapeada resolve)
-- =====================================================================
create or replace function public.commit_financial_import_trusted(
  p_actor_id uuid,
  p_organization_id uuid,
  p_original_filename text,
  p_file_sha256 text,
  p_file_size_bytes bigint,
  p_storage_path text,
  p_records jsonb,
  p_bank_identity jsonb,
  p_account_id uuid default null
)
returns table(batch_id uuid, inserted_count integer, duplicate_count integer, rejected_count integer)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'private'
as $function$
declare
  v_result record;
  v_source_id uuid;
  v_account_id uuid;
  v_bank_code text;
  v_branch_id text;
  v_account_number text;
  v_institution text;
  v_selected_bank_code text;
  v_selected_branch_id text;
  v_selected_account_number text;
  v_source_type text := case
    when lower(p_original_filename) like '%.ofx' then 'ofx'
    else 'csv'
  end;
begin
  if auth.role() <> 'service_role' then
    raise exception 'trusted backend role required' using errcode = '42501';
  end if;
  if p_actor_id is null then
    raise exception 'verified actor is required' using errcode = '42501';
  end if;
  perform set_config('request.jwt.claim.sub', p_actor_id::text, true);
  if not exists (
    select 1 from public.organization_memberships m
    where m.organization_id = p_organization_id
      and m.user_id = p_actor_id
      and m.role in ('owner','admin','operator')
  ) then
    raise exception 'organization access denied' using errcode = '42501';
  end if;

  if p_account_id is not null and not exists (
    select 1 from public.financial_accounts a
    where a.id = p_account_id and a.organization_id = p_organization_id
  ) then
    raise exception 'selected account does not belong to organization' using errcode = '42501';
  end if;

  v_bank_code := nullif(trim(p_bank_identity->>'institutionCode'), '');
  v_branch_id := nullif(trim(p_bank_identity->>'branchId'), '');
  v_account_number := nullif(trim(p_bank_identity->>'accountNumber'), '');
  v_institution := coalesce(
    nullif(trim(p_bank_identity->>'institutionName'), ''),
    case when v_bank_code is not null
      then 'Instituição não catalogada (código ' || v_bank_code || ')'
      when p_account_id is not null then 'Importação CSV'
      else 'Instituição não identificada' end
  );

  if p_account_id is not null and p_bank_identity is not null then
    select a.bank_code, a.branch_id, a.external_reference
      into v_selected_bank_code, v_selected_branch_id, v_selected_account_number
    from public.financial_accounts a
    where a.id = p_account_id and a.organization_id = p_organization_id;
    if v_bank_code is not null
       and coalesce(nullif(ltrim(v_selected_bank_code, '0'), ''), '0')
           is distinct from coalesce(nullif(ltrim(v_bank_code, '0'), ''), '0') then
      raise exception 'selected account bank identity does not match source' using errcode = '22023';
    end if;
    if v_branch_id is not null and v_selected_branch_id is distinct from v_branch_id then
      raise exception 'selected account branch does not match source' using errcode = '22023';
    end if;
    if v_account_number is not null and v_selected_account_number is distinct from v_account_number then
      raise exception 'selected account number does not match source' using errcode = '22023';
    end if;
  end if;

  if p_bank_identity is not null or p_account_id is not null then
    perform pg_advisory_xact_lock(hashtextextended(
      p_organization_id::text || ':' || v_source_type || ':' ||
      coalesce(nullif(ltrim(v_bank_code, '0'), ''), '0') || ':' || coalesce(v_branch_id,'?') || ':' ||
      coalesce(v_account_number,'?'), 0
    ));
  end if;

  -- Conta mapeada: seleção assistida ou conta já cadastrada que casa com a
  -- identidade do extrato. Lote 5: sem conta mapeada, recusa nomeada —
  -- importar nunca cadastra conta nem pasta por conta própria.
  v_account_id := p_account_id;
  if v_account_id is null and p_bank_identity is not null and v_account_number is not null then
    select a.id into v_account_id
    from public.financial_accounts a
    where a.organization_id = p_organization_id
      and a.external_reference = v_account_number
      and coalesce(nullif(ltrim(a.bank_code, '0'), ''), '0')
          is not distinct from coalesce(nullif(ltrim(v_bank_code, '0'), ''), '0')
      and a.branch_id is not distinct from v_branch_id
    order by a.created_at asc
    limit 1;
  end if;
  if v_account_id is null then
    raise exception 'financial_import_account_unmapped: banco % sem conta mapeada neste workspace; cadastre a conta antes de importar', v_institution
      using errcode = '22023';
  end if;

  if p_bank_identity is not null or p_account_id is not null then
    select ds.id into v_source_id
    from public.data_sources ds
    where ds.organization_id = p_organization_id
      and ds.source_type = v_source_type
      and ds.provider = v_institution
      and coalesce(nullif(ltrim(ds.configuration->>'institution_code', '0'), ''), '0')
          is not distinct from coalesce(nullif(ltrim(v_bank_code, '0'), ''), '0')
    order by ds.created_at asc
    limit 1;

    if v_source_id is null then
      insert into public.data_sources
        (organization_id, source_type, provider, display_name, configuration, status)
      values
        (p_organization_id, v_source_type, v_institution, v_institution,
         jsonb_build_object(
           'institution_code', v_bank_code,
           'institution_name', v_institution,
           'branch_id', v_branch_id,
           'identification_status', p_bank_identity->>'identificationStatus'
         ), 'active')
      returning id into v_source_id;
    end if;
  end if;

  select * into v_result
  from private.commit_financial_import_trusted(
    p_actor_id, p_organization_id, p_original_filename, p_file_sha256,
    p_file_size_bytes, p_storage_path, p_records
  );

  if v_source_id is not null then
    update public.import_batches
    set data_source_id = v_source_id,
        metadata = metadata || jsonb_build_object(
          'bank_identity', coalesce(p_bank_identity, '{}'::jsonb),
          'account_id', v_account_id,
          'association_mode', case
            when p_account_id is not null then 'assisted'
            else 'automatic'
          end
        )
    where id = v_result.batch_id and organization_id = p_organization_id;

    update public.financial_records
    set data_source_id = v_source_id,
        account_id = v_account_id
    where organization_id = p_organization_id
      and import_batch_id = v_result.batch_id;
  end if;

  return query select v_result.batch_id, v_result.inserted_count,
                      v_result.duplicate_count, v_result.rejected_count;
end;
$function$;

revoke all on function public.commit_financial_import_trusted(uuid,uuid,text,text,bigint,text,jsonb,jsonb,uuid) from public, anon, authenticated;
grant execute on function public.commit_financial_import_trusted(uuid,uuid,text,text,bigint,text,jsonb,jsonb,uuid) to service_role;

comment on function public.commit_financial_import_trusted(uuid,uuid,text,text,bigint,text,jsonb,jsonb,uuid) is
  'Trusted import with tenant-scoped bank identity resolution. Lote 5: sem conta mapeada, recusa nomeada; conta nunca é inventada na importação.';

-- =====================================================================
-- 3) Qualidade Omie nos títulos: placeholder/código cru/inventado = null
-- =====================================================================
alter table public.payable_titles alter column supplier_name drop not null;
alter table public.receivable_titles alter column customer_name drop not null;

create or replace function public.normalize_omie_title_quality()
returns trigger
language plpgsql
set search_path to 'pg_catalog', 'public'
as $function$
begin
  -- Só título de origem Omie: importação manual nomeia como o operador deu.
  if coalesce(new.source_system, '') <> 'omie_api' then
    return new;
  end if;
  if tg_table_name = 'payable_titles' then
    if new.supplier_name ~ '^Omie( [0-9]+)?$' or new.supplier_name ~ '^[0-9]+(\.[0-9]+)*$' then
      new.supplier_name := nullif(btrim(coalesce(new.counterparty_legal_name, '')), '');
    end if;
  else
    if new.customer_name ~ '^Omie( [0-9]+)?$' or new.customer_name ~ '^[0-9]+(\.[0-9]+)*$' then
      new.customer_name := nullif(btrim(coalesce(new.counterparty_legal_name, '')), '');
    end if;
  end if;
  -- Categoria ausente é null sinalizado: lado inventado ou código cru sem
  -- nome nunca persiste como categoria (o código fica em category_code).
  if lower(coalesce(new.category, '')) in ('payable', 'receivable')
     or new.category ~ '^[0-9]+(\.[0-9]+)*$' then
    new.category := null;
  end if;
  if new.bank_account ~ '^[0-9]+(\.[0-9]+)*$' then
    new.bank_account := null;
  end if;
  -- Lixo numérico vira null: 0 em juros/multa/desconto e códigos é ausência
  -- de fonte, não valor afirmado.
  if new.settlement_interest_minor = 0 then new.settlement_interest_minor := null; end if;
  if new.settlement_fine_minor = 0 then new.settlement_fine_minor := null; end if;
  if new.settlement_discount_minor = 0 then new.settlement_discount_minor := null; end if;
  if new.counterparty_code = 0 then new.counterparty_code := null; end if;
  if new.bank_account_code = 0 then new.bank_account_code := null; end if;
  return new;
end;
$function$;

drop trigger if exists payable_titles_omie_quality on public.payable_titles;
create trigger payable_titles_omie_quality
  before insert or update on public.payable_titles
  for each row execute function public.normalize_omie_title_quality();

drop trigger if exists receivable_titles_omie_quality on public.receivable_titles;
create trigger receivable_titles_omie_quality
  before insert or update on public.receivable_titles
  for each row execute function public.normalize_omie_title_quality();

-- Backfill do estado atual com a mesma régua (trigger dispara no update).
update public.payable_titles set updated_at = updated_at
where source_system = 'omie_api'
  and (supplier_name ~ '^Omie( [0-9]+)?$'
    or lower(coalesce(category, '')) in ('payable', 'receivable')
    or category ~ '^[0-9]+(\.[0-9]+)*$'
    or bank_account ~ '^[0-9]+(\.[0-9]+)*$');
update public.receivable_titles set updated_at = updated_at
where source_system = 'omie_api'
  and (customer_name ~ '^Omie( [0-9]+)?$'
    or lower(coalesce(category, '')) in ('payable', 'receivable')
    or category ~ '^[0-9]+(\.[0-9]+)*$'
    or bank_account ~ '^[0-9]+(\.[0-9]+)*$');

-- =====================================================================
-- 4) Config da régua por organização no servidor
-- =====================================================================
create table if not exists public.organization_reconciliation_config (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  include_settled_titles boolean not null default true,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.organization_reconciliation_config enable row level security;

revoke all on public.organization_reconciliation_config from public, anon, authenticated;
grant select, insert, update on public.organization_reconciliation_config to authenticated;
grant all on public.organization_reconciliation_config to service_role;

drop policy if exists "Organization members read reconciliation config" on public.organization_reconciliation_config;
create policy "Organization members read reconciliation config"
  on public.organization_reconciliation_config for select to authenticated
  using (exists (
    select 1 from public.organization_memberships m
    where m.organization_id = organization_reconciliation_config.organization_id
      and m.user_id = (select auth.uid())
  ));

drop policy if exists "Organization owners manage reconciliation config" on public.organization_reconciliation_config;
create policy "Organization owners manage reconciliation config"
  on public.organization_reconciliation_config for all to authenticated
  using (exists (
    select 1 from public.organization_memberships m
    where m.organization_id = organization_reconciliation_config.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ))
  with check (exists (
    select 1 from public.organization_memberships m
    where m.organization_id = organization_reconciliation_config.organization_id
      and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin')
  ));

comment on table public.organization_reconciliation_config is
  'Config da régua por organização no servidor (lote 5). Fachada do lote 4 congelada: só include_settled_titles é personalizável.';
