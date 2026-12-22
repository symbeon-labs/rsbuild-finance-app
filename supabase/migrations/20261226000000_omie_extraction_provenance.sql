-- Omie extraction provenance (sucessora da PR #274): vincula cada título
-- sincronizado ao integration_runs que o extraiu.
-- FK composta (organization_id, source_extraction_id) garante que o run
-- pertence ao mesmo tenant do título; coluna anulável preserva títulos
-- históricos e os modos fora da trilha (history/movements/products).
-- O código tolera a ausência desta coluna (sinaliza no resumo do run),
-- então a ordem migration/código não quebra o sync operacional.

alter table public.payable_titles
  add column if not exists source_extraction_id uuid;

alter table public.receivable_titles
  add column if not exists source_extraction_id uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'payable_titles_source_extraction_fk'
      and conrelid = 'public.payable_titles'::regclass
  ) then
    alter table public.payable_titles
      add constraint payable_titles_source_extraction_fk
      foreign key (organization_id, source_extraction_id)
      references public.integration_runs(organization_id, id)
      on delete restrict;
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'receivable_titles_source_extraction_fk'
      and conrelid = 'public.receivable_titles'::regclass
  ) then
    alter table public.receivable_titles
      add constraint receivable_titles_source_extraction_fk
      foreign key (organization_id, source_extraction_id)
      references public.integration_runs(organization_id, id)
      on delete restrict;
  end if;
end $$;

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
