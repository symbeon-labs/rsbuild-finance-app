-- F01: Recover legacy payable rows without deleting the original ledger records.
alter table public.receivable_titles
  add column if not exists legacy_migrated_at timestamptz,
  add column if not exists legacy_migrated_payable_id uuid;

create index if not exists receivable_titles_legacy_migrated_idx
  on public.receivable_titles (organization_id, legacy_migrated_at)
  where legacy_migrated_at is not null;

insert into public.payable_titles (
  id, organization_id, supplier_name, supplier_document, document_number,
  issue_date, due_date, amount_minor, currency, category, cost_center,
  bank_account, payment_method, source_system, source_reference,
  deduplication_key, status, notes, created_by, created_at, updated_at,
  paid_amount_minor, balance_minor, settlement_date
)
select
  r.id, r.organization_id, left(trim(r.customer_name),200), r.customer_doc,
  left(trim(r.document_number),100), r.issue_date, r.due_date, r.amount_minor,
  'BRL', null, null,
  null, null, 'legacy_recovery', r.id::text,
  md5(concat_ws('|',
    r.organization_id::text, 'payable', lower(trim(r.document_number)),
    coalesce(nullif(r.customer_doc,''), lower(trim(r.customer_name))),
    r.due_date::text, r.amount_minor::text
  )),
  'open',
  'Recuperado do ledger legado receivable_titles. O campo bank_account original continha valor monetário e foi intencionalmente descartado; status de pagamento não possuía evidência de liquidação.',
  r.created_by, r.created_at, now(),
  0, r.amount_minor, null
from public.receivable_titles r
where r.category = 'payable'
  and r.amount_minor > 0
  and nullif(trim(r.document_number),'') is not null
  and nullif(trim(r.customer_name),'') is not null
  and r.due_date is not null
  and r.legacy_migrated_at is null
on conflict (organization_id, deduplication_key)
  where deduplication_key is not null
do nothing;

update public.receivable_titles r
set legacy_migrated_at = now(),
    legacy_migrated_payable_id = p.id
from public.payable_titles p
where p.id = r.id
  and p.organization_id = r.organization_id
  and p.source_system = 'legacy_recovery'
  and r.category = 'payable'
  and r.legacy_migrated_at is null;
