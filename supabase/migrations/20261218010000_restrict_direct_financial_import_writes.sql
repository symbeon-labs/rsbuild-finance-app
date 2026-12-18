-- Financial imports must enter through the trusted, atomic RPC.
-- Direct Data API writes allowed the clean-load-v2 Python process to persist
-- records and batches without committing counters, provenance and audit events.

revoke insert on table public.financial_records
  from public, anon, authenticated, service_role;
revoke insert on table public.import_batches
  from public, anon, authenticated, service_role;
revoke insert on table public.data_sources
  from public, anon, authenticated, service_role;

drop policy if exists "operators insert financial records" on public.financial_records;
drop policy if exists "operators insert import batches" on public.import_batches;
drop policy if exists "operators insert data sources" on public.data_sources;

comment on table public.financial_records is
  'Financial movements. Inserts are restricted to trusted transactional import routines; application users retain tenant-scoped reads and reconciliation updates.';
comment on table public.import_batches is
  'Import lifecycle and counters. Inserts are restricted to trusted transactional import routines.';
comment on table public.data_sources is
  'Tenant source registry. New sources are created inside trusted transactional import routines.';
