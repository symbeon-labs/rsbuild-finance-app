-- Lote 2/5 auditoria 2026-12-28 — portas laterais.
-- Título/movimento ERP manual fechado em workspace Omie (rota + RPC +
-- trigger, porque RPC/tabela são chamáveis direto), origem sempre fixa
-- do servidor/banco (nunca do cliente) e proveniência com constraint.
-- Sincronização Omie escreve via service_role (auth.uid() nulo) e segue
-- intacta; usuário autenticado nunca forja omie/omie_api nem rótulo Omie.
begin;

-- Workspace Omie: slug homologado/promovido (mesma regra do app) OU
-- credencial Omie configurada.
create or replace function public.is_omie_workspace(p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.organizations o
    where o.id = p_organization_id
      and (
        lower(o.slug) like '%\_qa'
        or lower(o.slug) like '%sandbox%'
        or lower(o.slug) in ('mundo_sabor', 'mundo-do-sabor')
        or exists (
          select 1 from public.organization_erp_credentials c
          where c.organization_id = o.id and c.provider = 'omie'
        )
      )
  );
$$;
revoke all on function public.is_omie_workspace(uuid) from public, anon;
grant execute on function public.is_omie_workspace(uuid) to authenticated, service_role;

-- Proveniência fechada: só sincronização Omie, importação manual
-- nomeada ou recuperação legada conhecida. Valor novo exige migration.
alter table public.receivable_titles
  drop constraint if exists receivable_titles_source_system_check;
alter table public.receivable_titles
  add constraint receivable_titles_source_system_check
  check (source_system is null or source_system in ('omie_api', 'manual_import', 'legacy_recovery'));
alter table public.payable_titles
  drop constraint if exists payable_titles_source_system_check;
alter table public.payable_titles
  add constraint payable_titles_source_system_check
  check (source_system is null or source_system in ('omie_api', 'manual_import', 'legacy_recovery'));

-- Snapshot ERP: rótulo manual fixo ou rótulo de sincronização Omie
-- (quem pode escrever cada um é o trigger abaixo).
alter table public.erp_snapshots
  drop constraint if exists erp_snapshots_source_label_check;
alter table public.erp_snapshots
  add constraint erp_snapshots_source_label_check
  check (source_label is null or source_label = 'manual_import' or source_label like 'Omie %');

-- Título: usuário autenticado não insere manual em workspace Omie e
-- nunca altera proveniência (nem para omie_api, nem apagando a origem).
create or replace function public.guard_manual_title_origin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if public.is_omie_workspace(new.organization_id) then
      raise exception 'manual_title_import_closed_omie_workspace' using errcode = '42501';
    end if;
    if coalesce(new.source_system, '') in ('omie', 'omie_api') then
      raise exception 'manual_source_forgery_refused' using errcode = '42501';
    end if;
    new.source_system := 'manual_import';
  elsif new.source_system is distinct from old.source_system then
    raise exception 'title_source_system_immutable_for_user' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_manual_title_origin() from public, anon, authenticated;

drop trigger if exists receivable_titles_manual_origin_guard on public.receivable_titles;
create trigger receivable_titles_manual_origin_guard
  before insert or update of source_system on public.receivable_titles
  for each row execute function public.guard_manual_title_origin();
drop trigger if exists payable_titles_manual_origin_guard on public.payable_titles;
create trigger payable_titles_manual_origin_guard
  before insert or update of source_system on public.payable_titles
  for each row execute function public.guard_manual_title_origin();

-- Snapshot/movimento ERP manual: fechado em workspace Omie; fora dele o
-- rótulo é forçado para manual_import (cliente não forja "Omie ...").
create or replace function public.guard_manual_erp_snapshot_origin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if public.is_omie_workspace(new.organization_id) then
      raise exception 'manual_erp_import_closed_omie_workspace' using errcode = '42501';
    end if;
    new.source_label := 'manual_import';
  elsif new.source_label is distinct from old.source_label then
    raise exception 'erp_snapshot_source_label_immutable_for_user' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_manual_erp_snapshot_origin() from public, anon, authenticated;

drop trigger if exists erp_snapshots_manual_origin_guard on public.erp_snapshots;
create trigger erp_snapshots_manual_origin_guard
  before insert or update of source_label on public.erp_snapshots
  for each row execute function public.guard_manual_erp_snapshot_origin();

create or replace function public.guard_manual_erp_movement_origin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and coalesce(auth.role(), '') <> 'service_role' and public.is_omie_workspace(new.organization_id) then
    raise exception 'manual_erp_import_closed_omie_workspace' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_manual_erp_movement_origin() from public, anon, authenticated;

drop trigger if exists erp_movements_manual_origin_guard on public.erp_movements;
create trigger erp_movements_manual_origin_guard
  before insert on public.erp_movements
  for each row execute function public.guard_manual_erp_movement_origin();

-- RPC de importação manual: gate Omie + origem fixa no banco, mesmo se
-- a rota for contornada e o payload declarar sourceSystem forjado.
create or replace function public.import_financial_titles(
  p_organization_id uuid,
  p_titles jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  item jsonb;
  v_amount bigint;
  v_paid bigint;
  v_balance bigint;
  v_due date;
  v_issue date;
  v_settlement date;
  v_due_time time;
  v_issue_time time;
  v_settlement_time time;
  v_direction text;
  v_dedup text;
  v_status text;
  v_inserted_receivable integer := 0;
  v_inserted_payable integer := 0;
  v_skipped integer := 0;
  v_rows integer := 0;
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  if p_organization_id is null or p_titles is null or jsonb_typeof(p_titles) <> 'array'
     or jsonb_array_length(p_titles) = 0 or jsonb_array_length(p_titles) > 5000 then
    raise exception 'invalid_titles_payload' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.organization_memberships m
    where m.organization_id = p_organization_id
      and m.user_id = auth.uid()
      and m.role in ('owner','admin','operator')
  ) then
    raise exception 'organization_access_denied' using errcode = '42501';
  end if;

  -- Lote 2: em workspace Omie título só nasce da sincronização; a RPC é
  -- fronteira chamável direto, então o gate mora aqui também.
  if public.is_omie_workspace(p_organization_id) then
    raise exception 'manual_title_import_closed_omie_workspace' using errcode = '42501';
  end if;

  for item in select value from jsonb_array_elements(p_titles)
  loop
    v_rows := v_rows + 1;
    v_direction := lower(coalesce(item->>'direction','receivable'));
    if v_direction not in ('receivable','payable') then
      raise exception 'invalid_title_direction' using errcode = '22023';
    end if;

    v_amount := round((item->>'amount')::numeric * 100)::bigint;
    v_paid := greatest(0, round(coalesce(nullif(item->>'paidAmount','')::numeric,0) * 100)::bigint);
    v_balance := case when nullif(item->>'balance','') is null then greatest(v_amount-v_paid,0)
                      else greatest(0,round((item->>'balance')::numeric*100)::bigint) end;
    v_due := (item->>'dueDate')::date;
    v_issue := nullif(item->>'issueDate','')::date;
    v_settlement := nullif(item->>'settlementDate','')::date;
    v_due_time := nullif(item->>'dueTime','')::time;
    v_issue_time := nullif(item->>'issueTime','')::time;
    v_settlement_time := nullif(item->>'settlementTime','')::time;

    -- In the Omie parser, an explicit settlement date means the title is fully settled.
    if v_settlement is not null then
      v_paid := v_amount;
      v_balance := 0;
    end if;

    if v_amount <= 0 or v_paid > v_amount or v_balance > v_amount or v_due is null or length(trim(coalesce(item->>'documentNumber',''))) = 0
       or length(trim(coalesce(item->>'customerName',''))) = 0 then
      raise exception 'invalid_title_fields' using errcode = '22023';
    end if;

    v_dedup := md5(concat_ws('|',
      p_organization_id::text, v_direction,
      lower(trim(item->>'documentNumber')),
      coalesce(nullif(item->>'customerDoc',''), lower(trim(item->>'customerName'))),
      v_due::text, v_amount::text
    ));

    if v_direction = 'payable' then
      v_status := case when coalesce(item->>'status','') in ('cancelado','cancelled') then 'cancelled'
                       when v_paid >= v_amount then 'paid'
                       when v_paid > 0 then 'partially_paid'
                       else 'open' end;
      insert into public.payable_titles (
        organization_id, supplier_name, supplier_document, document_number,
        issue_date, due_date, due_time, issue_time, settlement_time, amount_minor, bank_account, category,
        source_system, source_reference, deduplication_key, status,
        paid_amount_minor, balance_minor, settlement_date, created_by, notes
      ) values (
        p_organization_id, left(trim(item->>'customerName'),200),
        nullif(item->>'customerDoc',''), left(trim(item->>'documentNumber'),100),
        v_issue, v_due, v_due_time, v_issue_time, v_settlement_time, v_amount, nullif(item->>'bankAccount',''),
        nullif(item->>'category',''), 'manual_import',
        case when nullif(trim(item->>'sourceReference'),'') is null then null else 'manual_import:' || left(trim(item->>'sourceReference'),140) end, v_dedup, v_status,
        least(v_paid,v_amount), v_balance, v_settlement, auth.uid(),
        nullif(item->>'notes','')
      ) on conflict (organization_id,deduplication_key) where deduplication_key is not null
      do nothing;
      if found then v_inserted_payable := v_inserted_payable + 1;
      else v_skipped := v_skipped + 1; end if;
    else
      v_status := case when coalesce(item->>'status','') in ('cancelado','cancelled') then 'cancelado'
                       when v_paid >= v_amount then 'baixado'
                       when v_paid > 0 then 'parcial'
                       else 'pendente' end;
      insert into public.receivable_titles (
        organization_id, document_number, customer_name, customer_doc,
        amount_minor, due_date, issue_date, due_time, issue_time, settlement_time, bank_account, category, our_number,
        status, created_by, paid_amount_minor, balance_minor, settlement_date,
        source_system, source_reference, deduplication_key, notes
      ) values (
        p_organization_id, left(trim(item->>'documentNumber'),100),
        left(trim(item->>'customerName'),200), nullif(item->>'customerDoc',''),
        v_amount, v_due, v_issue, v_due_time, v_issue_time, v_settlement_time, nullif(item->>'bankAccount',''),
        nullif(item->>'category',''), nullif(item->>'ourNumber',''),
        v_status, auth.uid(), least(v_paid,v_amount), v_balance, v_settlement,
        'manual_import', case when nullif(trim(item->>'sourceReference'),'') is null then null else 'manual_import:' || left(trim(item->>'sourceReference'),140) end,
        v_dedup, nullif(item->>'notes','')
      ) on conflict (organization_id,deduplication_key) where deduplication_key is not null
      do nothing;
      if found then v_inserted_receivable := v_inserted_receivable + 1;
      else v_skipped := v_skipped + 1; end if;
    end if;
  end loop;

  return jsonb_build_object(
    'receivedCount',v_rows,
    'insertedReceivableCount',v_inserted_receivable,
    'insertedPayableCount',v_inserted_payable,
    'skippedDuplicateCount',v_skipped
  );
end;
$$;

revoke all on function public.import_financial_titles(uuid, jsonb) from public, anon;
grant execute on function public.import_financial_titles(uuid, jsonb) to authenticated;

commit;
