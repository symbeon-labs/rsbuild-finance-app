-- The service-role key must not be able to bypass the trusted import pipeline.
-- Authenticated operators retain the legacy tenant-scoped financial-record insert
-- capability (RLS derives created_by and forces pending status); metadata rows and
-- privileged backend inserts are restricted to the trusted transactional RPC.

revoke insert on table public.financial_records
  from public, anon, service_role;
revoke insert on table public.import_batches
  from public, anon, authenticated, service_role;
revoke insert on table public.data_sources
  from public, anon, authenticated, service_role;

drop policy if exists "operators insert import batches" on public.import_batches;
drop policy if exists "operators insert data sources" on public.data_sources;

comment on table public.financial_records is
  'Financial movements. Privileged backend inserts are restricted to trusted transactional import routines; authenticated operator inserts remain tenant-scoped by RLS and are forced to pending status.';
comment on table public.import_batches is
  'Import lifecycle and counters. Inserts are restricted to trusted transactional import routines.';
comment on table public.data_sources is
  'Tenant source registry. New sources are created inside trusted transactional import routines.';
