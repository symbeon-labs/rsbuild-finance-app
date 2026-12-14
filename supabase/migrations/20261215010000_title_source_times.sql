-- Financial title ingestion: keep receivables and payables in separate ledgers.
-- This migration is intentionally schema-only; it does not rewrite existing imports.

alter table public.receivable_titles
  add column if not exists paid_amount_minor bigint not null default 0,
  add column if not exists balance_minor bigint,
  add column if not exists settlement_date date,
  add column if not exists due_time time,
  add column if not exists issue_time time,
  add column if not exists settlement_time time,
  add column if not exists import_batch_id uuid,
  add column if not exists source_system text,
  add column if not exists source_reference text,
  add column if not exists deduplication_key text,
  add column if not exists notes text;

alter table public.receivable_titles
  drop constraint if exists receivable_titles_status_check;
alter table public.receivable_titles
  add constraint receivable_titles_status_check
  check (status = any (array['pendente','parcial','baixado','cancelado']));

alter table public.payable_titles
  add column if not exists paid_amount_minor bigint not null default 0,
  add column if not exists balance_minor bigint,
  add column if not exists settlement_date date,
  add column if not exists due_time time,
  add column if not exists issue_time time,
  add column if not exists settlement_time time;

alter table public.payable_titles
  drop constraint if exists payable_titles_status_check;
alter table public.payable_titles
  add constraint payable_titles_status_check
  check (status = any (array['open','partially_paid','paid','cancelled']));

create unique index if not exists receivable_titles_org_dedup_key_uidx
  on public.receivable_titles (organization_id, deduplication_key)
  where deduplication_key is not null;

create unique index if not exists payable_titles_org_dedup_key_uidx
  on public.payable_titles (organization_id, deduplication_key)
  where deduplication_key is not null;

create or replace function public.import_financial_titles(
  p_organization_id uuid,
  p_titles jsonb
)
returns jsonb
language plpgsql
security invoker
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
        nullif(item->>'category',''), nullif(item->>'sourceSystem',''),
        nullif(item->>'sourceReference',''), v_dedup, v_status,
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
        nullif(item->>'sourceSystem',''), nullif(item->>'sourceReference',''),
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

drop policy if exists "operators insert payable titles" on public.payable_titles;
create policy "operators insert payable titles"
  on public.payable_titles
  for insert
  to authenticated
  with check (
    exists (
      select 1 from public.organization_memberships m
      where m.organization_id = payable_titles.organization_id
        and m.user_id = (select auth.uid())
        and m.role in ('owner','admin','operator')
    )
  );

revoke all on function public.import_financial_titles(uuid,jsonb) from public, anon;
grant execute on function public.import_financial_titles(uuid,jsonb) to authenticated;

-- Supabase Data API no longer exposes newly-created tables automatically.
-- The invoker RPC needs INSERT, and the finance API needs SELECT; RLS remains
-- the tenant boundary for both operations.
grant select, insert on table public.payable_titles to authenticated;

