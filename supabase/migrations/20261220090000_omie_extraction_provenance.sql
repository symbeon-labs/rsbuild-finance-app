-- Omie extraction provenance: retain the integration run on every synchronized title.
alter table public.payable_titles
  add column if not exists source_extraction_id uuid
  references public.integration_runs(id) on delete restrict;

alter table public.receivable_titles
  add column if not exists source_extraction_id uuid
  references public.integration_runs(id) on delete restrict;

create index if not exists payable_titles_org_extraction_idx
  on public.payable_titles (organization_id, source_extraction_id)
  where source_extraction_id is not null;

create index if not exists receivable_titles_org_extraction_idx
  on public.receivable_titles (organization_id, source_extraction_id)
  where source_extraction_id is not null;

comment on column public.payable_titles.source_extraction_id is
  'Integration run that last synchronized this Omie title; references integration_runs.';
comment on column public.receivable_titles.source_extraction_id is
  'Integration run that last synchronized this Omie title; references integration_runs.';
