begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(8);

select has_function('private','preserve_legacy_ofx_deduplication','legacy OFX trigger function is installed');
select has_trigger('public','financial_records','financial_records_preserve_legacy_ofx_deduplication','legacy OFX compatibility runs before insert');
select ok(
  (select pg_get_functiondef(p.oid) like '%pg_advisory_xact_lock%'
          and pg_get_functiondef(p.oid) not like '%legacy_ofx_identity_ambiguous%'
   from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='private' and p.proname='preserve_legacy_ofx_deduplication'),
  'legacy lookup is serialized and ambiguous identities are delegated to quarantine'
);

insert into public.organizations (id,legal_name,display_name,slug)
values ('a0f00000-0000-4000-8000-000000000001','OFX Dedup Test Ltda','OFX Dedup Test','ofx_dedup_test')
on conflict (id) do nothing;

insert into public.financial_accounts
  (id,organization_id,name,institution,bank_code,branch_id,account_type,currency,external_reference,is_active)
values
 ('a0f00000-0000-4000-8000-000000000011','a0f00000-0000-4000-8000-000000000001','Account A','Itaú','341','0001','checking','BRL','11111',true),
 ('a0f00000-0000-4000-8000-000000000012','a0f00000-0000-4000-8000-000000000001','Account B','Itaú','341','0001','checking','BRL','22222',true)
on conflict (id) do nothing;

-- Historical row used the original SHA256("ofx:" + FITID) organization-wide key.
insert into public.financial_records
 (id,organization_id,account_id,source_record_id,transaction_date,description,amount_minor,direction,category,deduplication_key,raw_payload)
values
 ('a0f00000-0000-4000-8000-000000000021','a0f00000-0000-4000-8000-000000000001',
  'a0f00000-0000-4000-8000-000000000011','FITID-LEGACY-A','2026-11-03','Legacy A',1000,'entrada','Teste',
  encode(extensions.digest('ofx:FITID-LEGACY-A','sha256'),'hex'),
  '{"bank_identity":{"institutionCode":"0341","branchId":"0001","accountNumber":"11111"},"import_origin":{"source_type":"ofx"}}');

-- Same account: new scoped key is rewritten to the legacy key and ignored by ON CONFLICT.
insert into public.financial_records
 (organization_id,account_id,source_record_id,transaction_date,description,amount_minor,direction,category,deduplication_key,raw_payload)
values
 ('a0f00000-0000-4000-8000-000000000001','a0f00000-0000-4000-8000-000000000011',
  'FITID-LEGACY-A','2026-11-03','Replay A',1000,'entrada','Teste',repeat('a',64),
  '{"selected_account_id":"a0f00000-0000-4000-8000-000000000011","import_origin":{"source_type":"ofx"}}')
on conflict (organization_id,deduplication_key) where deduplication_key is not null do nothing;

select is(
 (select count(*)::int from public.financial_records where organization_id='a0f00000-0000-4000-8000-000000000001' and source_record_id='FITID-LEGACY-A'),
 1,
 'reimporting a historical FITID into the same account does not insert a duplicate'
);

-- The same FITID in a different known account must remain a distinct transaction.
insert into public.financial_records
 (organization_id,account_id,source_record_id,transaction_date,description,amount_minor,direction,category,deduplication_key,raw_payload)
values
 ('a0f00000-0000-4000-8000-000000000001','a0f00000-0000-4000-8000-000000000012',
  'FITID-LEGACY-A','2026-11-03','Account B',1000,'entrada','Teste',repeat('b',64),
  '{"selected_account_id":"a0f00000-0000-4000-8000-000000000012","import_origin":{"source_type":"ofx"}}');

select is(
 (select count(*)::int from public.financial_records where organization_id='a0f00000-0000-4000-8000-000000000001' and source_record_id='FITID-LEGACY-A'),
 2,
 'the same historical FITID in another selected account remains insertable'
);

-- A historical row without account_id can still be matched through canonical bank identity.
insert into public.financial_records
 (organization_id,source_record_id,transaction_date,description,amount_minor,direction,category,deduplication_key,raw_payload)
values
 ('a0f00000-0000-4000-8000-000000000001','FITID-LEGACY-B','2026-11-03','Legacy B',2000,'entrada','Teste',
  encode(extensions.digest('ofx:FITID-LEGACY-B','sha256'),'hex'),
  '{"bank_identity":{"institutionCode":"0341","branchId":"0001","accountNumber":"33333"},"import_origin":{"source_type":"ofx"}}');

insert into public.financial_records
 (organization_id,source_record_id,transaction_date,description,amount_minor,direction,category,deduplication_key,raw_payload)
values
 ('a0f00000-0000-4000-8000-000000000001','FITID-LEGACY-B','2026-11-03','Replay B',2000,'entrada','Teste',repeat('c',64),
  '{"bank_identity":{"institutionCode":"341","branchId":"0001","accountNumber":"33333"},"import_origin":{"source_type":"ofx"}}')
on conflict (organization_id,deduplication_key) where deduplication_key is not null do nothing;

select is(
 (select count(*)::int from public.financial_records where organization_id='a0f00000-0000-4000-8000-000000000001' and source_record_id='FITID-LEGACY-B'),
 1,
 '0341 and 341 resolve to the same legacy bank identity'
);

-- Different account number with the same FITID must not be suppressed.
insert into public.financial_records
 (organization_id,source_record_id,transaction_date,description,amount_minor,direction,category,deduplication_key,raw_payload)
values
 ('a0f00000-0000-4000-8000-000000000001','FITID-LEGACY-B','2026-11-03','Account C',2000,'entrada','Teste',repeat('d',64),
  '{"bank_identity":{"institutionCode":"341","branchId":"0001","accountNumber":"44444"},"import_origin":{"source_type":"ofx"}}');

select is(
 (select count(*)::int from public.financial_records where organization_id='a0f00000-0000-4000-8000-000000000001' and source_record_id='FITID-LEGACY-B'),
 2,
 'same FITID with a different account number remains insertable'
);

-- An account-scoped historical row with insufficient incoming identity is not guessed.
insert into public.financial_records
 (organization_id,account_id,source_record_id,transaction_date,description,amount_minor,direction,category,deduplication_key,raw_payload)
values
 ('a0f00000-0000-4000-8000-000000000001','a0f00000-0000-4000-8000-000000000011',
  'FITID-LEGACY-C','2026-11-03','Legacy C',3000,'entrada','Teste',
  encode(extensions.digest('ofx:FITID-LEGACY-C','sha256'),'hex'),
  '{"bank_identity":{"institutionCode":"341","branchId":"0001","accountNumber":"11111"},"import_origin":{"source_type":"ofx"}}');

insert into public.financial_records
 (organization_id,source_record_id,transaction_date,description,amount_minor,direction,category,deduplication_key,raw_payload)
values
 ('a0f00000-0000-4000-8000-000000000001','FITID-LEGACY-C','2026-11-03','Ambiguous C',3000,'entrada','Teste',repeat('e',64),
  '{"bank_identity":{"institutionCode":"341"},"import_origin":{"source_type":"ofx"}}');

select is(
 (select count(*)::int from public.financial_records
  where organization_id='a0f00000-0000-4000-8000-000000000001'
    and source_record_id='FITID-LEGACY-C' and identity_review_required=true),
 1,
 'incomplete legacy identity is quarantined instead of aborting the import'
);

select * from finish();
rollback;
