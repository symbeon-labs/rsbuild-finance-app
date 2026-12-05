-- Financial closing cycle metadata on the canonical Data Intake pipeline.
alter table public.organization_documents
  add column if not exists financial_competence date,
  add column if not exists financial_document_role text;

alter table public.organization_documents
  drop constraint if exists organization_documents_financial_role_check;
alter table public.organization_documents
  add constraint organization_documents_financial_role_check
  check (
    financial_document_role is null
    or financial_document_role in ('bank_statement','receivable_titles','payable_titles','supporting_document')
  );

alter table public.organization_documents
  drop constraint if exists organization_documents_financial_metadata_pair_check;
alter table public.organization_documents
  add constraint organization_documents_financial_metadata_pair_check
  check ((financial_competence is null) = (financial_document_role is null));

alter table public.organization_documents
  drop constraint if exists organization_documents_financial_competence_check;
alter table public.organization_documents
  add constraint organization_documents_financial_competence_check
  check (
    financial_competence is null
    or extract(day from financial_competence) = 1
  );

alter table public.organization_document_upload_intents
  add column if not exists expected_financial_competence date,
  add column if not exists expected_financial_document_role text;

alter table public.organization_document_upload_intents
  drop constraint if exists organization_document_upload_intents_financial_role_check;
alter table public.organization_document_upload_intents
  add constraint organization_document_upload_intents_financial_role_check
  check (
    expected_financial_document_role is null
    or expected_financial_document_role in ('bank_statement','receivable_titles','payable_titles','supporting_document')
  );

alter table public.organization_document_upload_intents
  drop constraint if exists organization_document_upload_intents_financial_metadata_pair_check;
alter table public.organization_document_upload_intents
  add constraint organization_document_upload_intents_financial_metadata_pair_check
  check ((expected_financial_competence is null) = (expected_financial_document_role is null));

alter table public.organization_document_upload_intents
  drop constraint if exists organization_document_upload_intents_financial_competence_check;
alter table public.organization_document_upload_intents
  add constraint organization_document_upload_intents_financial_competence_check
  check (
    expected_financial_competence is null
    or extract(day from expected_financial_competence) = 1
  );

create index if not exists organization_documents_org_financial_cycle_idx
  on public.organization_documents (organization_id, financial_competence, financial_document_role, uploaded_at desc)
  where financial_competence is not null;

update storage.buckets
set allowed_mime_types = (
  select array_agg(distinct allowed.mime_type)
  from unnest(coalesce(allowed_mime_types, '{}'::text[]) || array['application/x-ofx']::text[]) as allowed(mime_type)
)
where id = 'rsbuild-data-intake';

comment on column public.organization_documents.financial_competence is
  'First day of the financial closing competence month; null for non-cycle documents.';
comment on column public.organization_documents.financial_document_role is
  'Financial closing role: bank_statement, receivable_titles, payable_titles or supporting_document.';
