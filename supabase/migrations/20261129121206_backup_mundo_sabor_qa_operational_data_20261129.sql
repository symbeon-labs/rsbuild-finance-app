create schema if not exists qa_reset_backup_20261129;

create table qa_reset_backup_20261129.financial_records as
select * from public.financial_records
where organization_id = '550e8400-e29b-41d4-a716-446655440002'::uuid;

create table qa_reset_backup_20261129.dre_classifications as
select * from public.dre_classifications
where organization_id = '550e8400-e29b-41d4-a716-446655440002'::uuid;

create table qa_reset_backup_20261129.dre_classification_events as
select * from public.dre_classification_events
where organization_id = '550e8400-e29b-41d4-a716-446655440002'::uuid;

create table qa_reset_backup_20261129.payable_titles as
select * from public.payable_titles
where organization_id = '550e8400-e29b-41d4-a716-446655440002'::uuid;

create table qa_reset_backup_20261129.receivable_titles as
select * from public.receivable_titles
where organization_id = '550e8400-e29b-41d4-a716-446655440002'::uuid;

create table qa_reset_backup_20261129.import_batches as
select * from public.import_batches
where organization_id = '550e8400-e29b-41d4-a716-446655440002'::uuid;

create table qa_reset_backup_20261129.source_artifacts as
select * from public.source_artifacts
where organization_id = '550e8400-e29b-41d4-a716-446655440002'::uuid;

create table qa_reset_backup_20261129.validation_runs as
select * from public.validation_runs
where organization_id = '550e8400-e29b-41d4-a716-446655440002'::uuid;

create table qa_reset_backup_20261129.backup_manifest (
  table_name text primary key,
  backed_up_rows bigint not null,
  backed_up_at timestamptz not null default now(),
  organization_id uuid not null
);

insert into qa_reset_backup_20261129.backup_manifest (table_name, backed_up_rows, organization_id)
select 'financial_records', count(*), '550e8400-e29b-41d4-a716-446655440002'::uuid from qa_reset_backup_20261129.financial_records
union all select 'dre_classifications', count(*), '550e8400-e29b-41d4-a716-446655440002'::uuid from qa_reset_backup_20261129.dre_classifications
union all select 'dre_classification_events', count(*), '550e8400-e29b-41d4-a716-446655440002'::uuid from qa_reset_backup_20261129.dre_classification_events
union all select 'payable_titles', count(*), '550e8400-e29b-41d4-a716-446655440002'::uuid from qa_reset_backup_20261129.payable_titles
union all select 'receivable_titles', count(*), '550e8400-e29b-41d4-a716-446655440002'::uuid from qa_reset_backup_20261129.receivable_titles
union all select 'import_batches', count(*), '550e8400-e29b-41d4-a716-446655440002'::uuid from qa_reset_backup_20261129.import_batches
union all select 'source_artifacts', count(*), '550e8400-e29b-41d4-a716-446655440002'::uuid from qa_reset_backup_20261129.source_artifacts
union all select 'validation_runs', count(*), '550e8400-e29b-41d4-a716-446655440002'::uuid from qa_reset_backup_20261129.validation_runs;