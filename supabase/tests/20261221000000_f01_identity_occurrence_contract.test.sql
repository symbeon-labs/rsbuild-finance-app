begin;

select plan(5);

select ok(
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'financial_records'
      and column_name = 'identity_review_required'
      and data_type = 'boolean'
      and is_nullable = 'NO'
  ),
  'financial_records exposes a non-null identity review quarantine flag'
);

select ok(
  exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and tablename = 'financial_records'
      and indexname = 'financial_records_identity_review_idx'
      and indexdef ilike '%where (identity_review_required = true)%'
  ),
  'identity review queue has a partial organization-scoped index'
);

select ok(
  exists (
    select 1
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'financial_records'
      and t.tgname = 'financial_records_z_classify_ofx_identity'
      and not t.tgisinternal
  ),
  'native OFX occurrence classifier trigger is installed'
);

select ok(
  exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private'
      and p.proname = 'classify_ofx_native_identity_occurrence'
      and pg_get_functiondef(p.oid) ilike '%native_id_reuse_or_correction%'
      and pg_get_functiondef(p.oid) ilike '%exact_replay%'
      and pg_get_functiondef(p.oid) ilike '%identity_review_required%'
  ),
  'classifier distinguishes exact replay from changed native-ID occurrence'
);

select ok(
  exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and tablename = 'financial_records'
      and indexname in ('financial_records_dedupe_idx','financial_records_org_dedup_key_uidx')
  ),
  'existing deduplication uniqueness remains available for replay idempotency'
);

select * from finish();

rollback;
