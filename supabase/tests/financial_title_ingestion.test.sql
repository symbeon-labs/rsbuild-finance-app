begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(15);

select has_function('public', 'import_financial_titles', array['uuid','jsonb'],
  'financial title import RPC exists');

select ok(
  (select p.prosecdef from pg_proc p
   join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.proname='import_financial_titles'
     and pg_get_function_identity_arguments(p.oid)='p_organization_id uuid, p_titles jsonb'),
  'financial title import RPC runs as SECURITY DEFINER trusted boundary'
);

select ok(has_table_privilege('authenticated','public.payable_titles','SELECT'),
  'authenticated role has SELECT grant required by the finance Data API');
select ok(not has_table_privilege('authenticated','public.payable_titles','INSERT'),
  'authenticated role has no direct INSERT grant on payable titles');
select ok(has_function_privilege('authenticated','public.import_financial_titles(uuid,jsonb)','EXECUTE')
  and not has_function_privilege('anon','public.import_financial_titles(uuid,jsonb)','EXECUTE'),
  'only authenticated callers can execute the import RPC');

insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, created_at, updated_at)
values
 ('a1111111-1111-4111-8111-111111111111','00000000-0000-0000-0000-000000000000',
  'authenticated','authenticated','title-import-a@test.invalid','',now(),now(),now()),
 ('b2222222-2222-4222-8222-222222222222','00000000-0000-0000-0000-000000000000',
  'authenticated','authenticated','title-import-b@test.invalid','',now(),now(),now())
on conflict (id) do nothing;

insert into public.organizations (id, legal_name, display_name, slug)
values
 ('a3333333-3333-4333-8333-333333333333','Title Import A Ltda','Title Import A','title_import_a'),
 ('b4444444-4444-4444-8444-444444444444','Title Import B Ltda','Title Import B','title_import_b')
on conflict (id) do nothing;

insert into public.organization_memberships (organization_id,user_id,role)
values
 ('a3333333-3333-4333-8333-333333333333','a1111111-1111-4111-8111-111111111111','operator'),
 ('b4444444-4444-4444-8444-444444444444','b2222222-2222-4222-8222-222222222222','operator')
on conflict do nothing;

set local role authenticated;
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub','a1111111-1111-4111-8111-111111111111',true);
select set_config('request.jwt.claims',
  '{"sub":"a1111111-1111-4111-8111-111111111111","role":"authenticated"}',true);

select is(
 (public.import_financial_titles(
  'a3333333-3333-4333-8333-333333333333',
  '[{"direction":"payable","documentNumber":"P-001","customerName":"Fornecedor A","amount":125.50,"paidAmount":25.50,"dueDate":"2026-12-15","category":"payable"}]'::jsonb
 )->>'insertedPayableCount')::int,
 1,
 'authorized operator imports payable title into payable ledger'
);

select is(
 (select count(*)::int from public.payable_titles
  where organization_id='a3333333-3333-4333-8333-333333333333'
    and document_number='P-001' and amount_minor=12550
    and paid_amount_minor=2550 and balance_minor=10000
    and status='partially_paid'),
 1,
 'payable ledger preserves amount, partial settlement and organization scope'
);

select is(
 (public.import_financial_titles(
  'a3333333-3333-4333-8333-333333333333',
  '[{"direction":"payable","documentNumber":"P-001","customerName":"Fornecedor A","amount":125.50,"paidAmount":25.50,"dueDate":"2026-12-15","category":"payable"}]'::jsonb
 )->>'skippedDuplicateCount')::int,
 1,
 'repeated payable import is idempotently skipped'
);

select is(
 (public.import_financial_titles(
  'a3333333-3333-4333-8333-333333333333',
  '[{"direction":"receivable","documentNumber":"R-001","customerName":"Cliente A","amount":300,"paidAmount":0,"dueDate":"2026-12-20"}]'::jsonb
 )->>'insertedReceivableCount')::int,
 1,
 'receivable direction is routed to receivable ledger'
);

select is(
 (public.import_financial_titles(
  'a3333333-3333-4333-8333-333333333333',
  '[{"direction":"payable","documentNumber":"P-SETTLED","customerName":"Fornecedor A","amount":80,"paidAmount":0,"dueDate":"2026-12-23","settlementDate":"2026-11-27"}]'::jsonb
 )->>'insertedPayableCount')::int,
 1,
 'explicit settlement date imports payable as fully settled even without a paid amount column'
);

select is(
 (select count(*)::int from public.payable_titles
  where organization_id='a3333333-3333-4333-8333-333333333333'
    and document_number='P-SETTLED' and paid_amount_minor=8000
    and balance_minor=0 and status='paid'),
 1,
 'settlement date is reflected consistently in paid amount, balance and status'
);

select throws_ok(
 $$select public.import_financial_titles(
  'a3333333-3333-4333-8333-333333333333',
  '[
    {"direction":"payable","documentNumber":"P-ROLLBACK","customerName":"Fornecedor A","amount":50,"dueDate":"2026-12-21"},
    {"direction":"payable","documentNumber":"P-INVALID","customerName":"Fornecedor A","amount":0,"dueDate":"2026-12-21"}
  ]'::jsonb
 )$$,
 '22023',
 null,
 'invalid row aborts the complete mixed batch'
);

select is(
 (select count(*)::int from public.payable_titles
  where organization_id='a3333333-3333-4333-8333-333333333333'
    and document_number='P-ROLLBACK'),
 0,
 'failed batch leaves no earlier rows partially committed'
);

select throws_ok(
 $$select public.import_financial_titles(
  'b4444444-4444-4444-8444-444444444444',
  '[{"direction":"payable","documentNumber":"P-CROSS","customerName":"Fornecedor B","amount":10,"dueDate":"2026-12-22"}]'::jsonb
 )$$,
 '42501',
 null,
 'operator cannot import titles into another organization'
);

select ok(
  (select c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public' and c.relname='payable_titles')
  and exists (select 1 from pg_policies where schemaname='public'
    and tablename='payable_titles' and policyname='members read payable titles')
  and not exists (select 1 from pg_policies where schemaname='public'
    and tablename='payable_titles' and policyname='operators insert payable titles'),
  'payable ledger keeps RLS enabled, member-read, and no direct operator insert'
);

select * from finish();
rollback;
