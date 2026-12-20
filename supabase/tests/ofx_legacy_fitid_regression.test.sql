begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(6);

select has_function('private','preserve_legacy_ofx_deduplication','hardened OFX trigger function exists');

insert into public.organizations (id,legal_name,display_name,slug)
values ('a0f00000-0000-4000-8000-000000000101','OFX FITID Regression Ltda','OFX FITID Regression','ofx_fitid_regression')
on conflict (id) do nothing;

insert into public.financial_accounts
  (id,organization_id,name,institution,bank_code,branch_id,account_type,currency,external_reference,is_active)
values
 ('a0f00000-0000-4000-8000-000000000111','a0f00000-0000-4000-8000-000000000101','Account A','Itaú','341','0001','checking','BRL','11111',true)
on conflict (id) do nothing;

-- Existing legacy FITID row.
insert into public.financial_records
 (id,organization_id,account_id,source_record_id,transaction_date,description,amount_minor,direction,category,deduplication_key,raw_payload)
values
 ('a0f00000-0000-4000-8000-000000000121','a0f00000-0000-4000-8000-000000000101',
  'a0f00000-0000-4000-8000-000000000111','FITID-REUSED-1','2026-11-03','Legacy movement',1000,'entrada','Teste',
  encode(extensions.digest('ofx:FITID-REUSED-1','sha256'),'hex'),
  '{"bank_identity":{"institutionCode":"0341","branchId":"0001","accountNumber":"11111"},"import_origin":{"source_type":"ofx"}}');

-- Same FITID/account/date/amount/direction is a replay and remains suppressed.
insert into public.financial_records
 (organization_id,account_id,source_record_id,transaction_date,description,amount_minor,direction,category,deduplication_key,raw_payload)
values
 ('a0f00000-0000-4000-8000-000000000101','a0f00000-0000-4000-8000-000000000111',
  'FITID-REUSED-1','2026-11-03','Replay',1000,'entrada','Teste',repeat('a',64),
  '{"selected_account_id":"a0f00000-0000-4000-8000-000000000111","import_origin":{"source_type":"ofx"}}')
on conflict (organization_id,deduplication_key) where deduplication_key is not null do nothing;

select is((select count(*)::int from public.financial_records where organization_id='a0f00000-0000-4000-8000-000000000101' and source_record_id='FITID-REUSED-1'),1,'exact replay remains idempotent');

-- Same FITID/account but a different date and amount is a distinct movement.
insert into public.financial_records
 (organization_id,account_id,source_record_id,transaction_date,description,amount_minor,direction,category,deduplication_key,raw_payload)
values
 ('a0f00000-0000-4000-8000-000000000101','a0f00000-0000-4000-8000-000000000111',
  'FITID-REUSED-1','2026-11-04','Legitimate reused FITID',2500,'entrada','Teste',repeat('b',64),
  '{"selected_account_id":"a0f00000-0000-4000-8000-000000000111","import_origin":{"source_type":"ofx"}}');

select is((select count(*)::int from public.financial_records where organization_id='a0f00000-0000-4000-8000-000000000101' and source_record_id='FITID-REUSED-1'),2,'reused FITID with a different transaction is retained');

-- Missing branch against a known historical branch is ambiguous, not a new movement.
insert into public.financial_records
 (organization_id,account_id,source_record_id,transaction_date,description,amount_minor,direction,category,deduplication_key,raw_payload)
values
 ('a0f00000-0000-4000-8000-000000000101','a0f00000-0000-4000-8000-000000000111',
  'FITID-REUSED-1','2026-11-05','Missing branch',3000,'entrada','Teste',repeat('c',64),
  '{"bank_identity":{"institutionCode":"341","accountNumber":"11111"},"import_origin":{"source_type":"ofx"}}');

select is(
 (select count(*)::int from public.financial_records
  where organization_id='a0f00000-0000-4000-8000-000000000101'
    and source_record_id='FITID-REUSED-1'
    and transaction_date='2026-11-05'
    and identity_review_required=true
    and raw_payload->'transaction_identity'->'review'->>'reason'='native_id_account_scope_incomplete'),
 1,
 'missing branch is persisted in quarantine without aborting the insert'
);

select ok(
 (select pg_get_functiondef(p.oid) like '%v_transaction_same%'
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.proname='preserve_legacy_ofx_deduplication'),
 'trigger compares date, amount and direction before suppressing a reused FITID'
);

select ok(
 (select pg_get_functiondef(p.oid) not like '%legacy_ofx_identity_ambiguous%'
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='private' and p.proname='preserve_legacy_ofx_deduplication'),
 'ambiguous identity is delegated to the quarantine classifier without raising'
);

select * from finish();
rollback;
