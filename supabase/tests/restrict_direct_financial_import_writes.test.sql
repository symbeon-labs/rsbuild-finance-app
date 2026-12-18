begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(12);

select ok(
  has_table_privilege('authenticated','public.financial_records','INSERT')
  and not has_table_privilege('service_role','public.financial_records','INSERT')
  and not has_table_privilege('anon','public.financial_records','INSERT'),
  'only tenant-scoped authenticated operators retain financial-record inserts; service_role cannot bypass the pipeline'
);
select ok(
  not has_table_privilege('authenticated','public.import_batches','INSERT')
  and not has_table_privilege('service_role','public.import_batches','INSERT')
  and not has_table_privilege('anon','public.import_batches','INSERT'),
  'import batches cannot be inserted directly through the Data API'
);
select ok(
  not has_table_privilege('authenticated','public.data_sources','INSERT')
  and not has_table_privilege('service_role','public.data_sources','INSERT')
  and not has_table_privilege('anon','public.data_sources','INSERT'),
  'data sources cannot be inserted directly through the Data API'
);

select ok(
  exists (select 1 from pg_policies where schemaname='public' and tablename='financial_records' and policyname='operators insert financial records')
  and not exists (select 1 from pg_policies where schemaname='public' and tablename='import_batches' and policyname='operators insert import batches')
  and not exists (select 1 from pg_policies where schemaname='public' and tablename='data_sources' and policyname='operators insert data sources'),
  'only the legacy tenant-scoped financial-record INSERT policy remains'
);

select ok(
  has_function_privilege('service_role','public.commit_financial_import_trusted(uuid,uuid,text,text,bigint,text,jsonb,jsonb,uuid)','EXECUTE')
  and not has_function_privilege('authenticated','public.commit_financial_import_trusted(uuid,uuid,text,text,bigint,text,jsonb,jsonb,uuid)','EXECUTE')
  and not has_function_privilege('anon','public.commit_financial_import_trusted(uuid,uuid,text,text,bigint,text,jsonb,jsonb,uuid)','EXECUTE'),
  'only the trusted backend can invoke the atomic import entrypoint'
);

select ok(
  (select prosecdef and pg_get_userbyid(proowner)='postgres'
   from pg_proc
   where oid='public.commit_financial_import_trusted(uuid,uuid,text,text,bigint,text,jsonb,jsonb,uuid)'::regprocedure),
  'trusted import executes under its controlled database owner'
);

select ok(
  has_table_privilege('authenticated','public.financial_records','SELECT')
  and has_table_privilege('authenticated','public.import_batches','SELECT'),
  'tenant members retain read access'
);

select ok(
  not has_table_privilege('authenticated','public.financial_records','UPDATE')
  and not has_column_privilege('authenticated','public.financial_records','status','UPDATE'),
  'authenticated clients cannot bypass the reconciliation decision workflow with direct updates'
);

select ok(
  has_table_privilege('service_role','public.financial_records','SELECT')
  and has_table_privilege('service_role','public.import_batches','SELECT'),
  'trusted backend retains read access for verification'
);

select ok(
  has_table_privilege('service_role','public.financial_records','UPDATE')
  and has_table_privilege('service_role','public.import_batches','UPDATE'),
  'trusted backend retains non-insert maintenance privileges where required'
);

select ok(
  has_table_privilege('service_role','public.data_sources','SELECT'),
  'trusted backend retains source registry read access'
);

select ok(
  not has_table_privilege('authenticated','public.data_sources','INSERT')
  and not has_table_privilege('authenticated','public.import_batches','INSERT'),
  'authenticated clients cannot bypass the import RPC by inserting metadata first'
);

select * from finish();
rollback;
