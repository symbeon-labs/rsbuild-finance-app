begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(8);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values ('71717171-7171-4171-8171-717171717171','00000000-0000-0000-0000-000000000000','authenticated','authenticated','data-intake-review@test.invalid','',now(),now(),now())
on conflict (id) do nothing;

insert into public.organizations (id, legal_name, display_name, slug)
values ('81818181-8181-4181-8181-818181818181','Data Intake QA Ltda','Data Intake QA','data_intake_review_qa')
on conflict (id) do nothing;

insert into public.organization_documents (
  id, organization_id, origin_module, document_type, status, original_filename,
  storage_path, media_type, file_size_bytes, file_sha256, uploaded_by
) values (
  '91919191-9191-4191-8191-919191919191','81818181-8181-4181-8181-818181818181',
  'finance','invoice','received','qa-invoice.pdf',
  '81818181-8181-4181-8181-818181818181/qa-invoice.pdf','application/pdf',128,
  repeat('a',64),'71717171-7171-4171-8171-717171717171'
);

set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);

select is(
  (select current_status from public.transition_organization_document(
    '81818181-8181-4181-8181-818181818181',
    '91919191-9191-4191-8191-919191919191',
    '71717171-7171-4171-8171-717171717171','under_review',null
  )),
  'under_review',
  'received document can enter review'
);
select is(
  (select previous_status from public.transition_organization_document(
    '81818181-8181-4181-8181-818181818181',
    '91919191-9191-4191-8191-919191919191',
    '71717171-7171-4171-8171-717171717171','accepted','validated'
  )),
  'under_review',
  'acceptance records the previous state'
);
select is(
  (select count(*)::int from public.organization_document_events
   where document_id='91919191-9191-4191-8191-919191919191'
     and event_type in ('review_started','accepted')),
  2,
  'each transition writes one corresponding event'
);
select throws_ok(
  $$select * from public.transition_organization_document(
    '81818181-8181-4181-8181-818181818181',
    '91919191-9191-4191-8191-919191919191',
    '71717171-7171-4171-8171-717171717171','rejected',null
  )$$,
  '22023', 'invalid_document_transition',
  'terminal state cannot be changed'
);
select throws_ok(
  $$select * from public.transition_organization_document(
    '82828282-8282-4282-8282-828282828282',
    '91919191-9191-4191-8191-919191919191',
    '71717171-7171-4171-8171-717171717171','under_review',null
  )$$,
  'P0002', 'document_not_found',
  'document cannot be transitioned through another organization'
);
select throws_ok(
  $$update public.organization_document_events set metadata='{}'::jsonb
    where document_id='91919191-9191-4191-8191-919191919191'$$,
  '55000', 'organization_document_events_are_append_only',
  'event rows reject updates'
);
select throws_ok(
  $$delete from public.organization_document_events
    where document_id='91919191-9191-4191-8191-919191919191'$$,
  '55000', 'organization_document_events_are_append_only',
  'event rows reject deletes'
);
select throws_ok(
  $$truncate public.organization_document_events$$,
  '55000', 'organization_document_events_are_append_only',
  'event table rejects truncation'
);

select * from finish();
rollback;
