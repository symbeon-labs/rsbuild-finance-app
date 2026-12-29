begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(24);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
 ('abababab-abab-4bab-8bab-abababababab','00000000-0000-0000-0000-000000000000','authenticated','authenticated','recon-operator@test.invalid','',now(),now(),now()),
 ('acacacac-acac-4cac-8cac-acacacacacac','00000000-0000-0000-0000-000000000000','authenticated','authenticated','recon-admin@test.invalid','',now(),now(),now()),
 ('adadadad-adad-4dad-8dad-adadadadadad','00000000-0000-0000-0000-000000000000','authenticated','authenticated','recon-foreign@test.invalid','',now(),now(),now())
on conflict (id) do nothing;

insert into public.organizations (id, legal_name, display_name, slug)
values
 ('b1111111-1111-4111-8111-111111111111','Recon QA Ltda','Recon QA','recon_decision_qa'),
 ('b2222222-2222-4222-8222-222222222222','Recon Foreign Ltda','Recon Foreign','recon_decision_foreign')
on conflict (id) do nothing;

insert into public.organization_memberships (organization_id,user_id,role)
values
 ('b1111111-1111-4111-8111-111111111111','abababab-abab-4bab-8bab-abababababab','operator'),
 ('b1111111-1111-4111-8111-111111111111','acacacac-acac-4cac-8cac-acacacacacac','admin'),
 ('b2222222-2222-4222-8222-222222222222','adadadad-adad-4dad-8dad-adadadadadad','operator')
on conflict do nothing;

insert into public.erp_snapshots (id, organization_id, source_label, record_count, created_by)
values
 ('c1111111-1111-4111-8111-111111111111','b1111111-1111-4111-8111-111111111111','Omie movimentos fixture',7,'abababab-abab-4bab-8bab-abababababab'),
 ('c2222222-2222-4222-8222-222222222222','b2222222-2222-4222-8222-222222222222','Omie movimentos foreign fixture',1,'adadadad-adad-4dad-8dad-adadadadadad')
on conflict (id) do nothing;

insert into public.financial_records
 (id, organization_id, transaction_date, description, amount_minor, direction, created_by)
values
 ('11111111-1111-4111-8111-111111111111','b1111111-1111-4111-8111-111111111111','2026-12-18','Exact bank',10000,'entrada','abababab-abab-4bab-8bab-abababababab'),
 ('22222222-2222-4222-8222-222222222222','b1111111-1111-4111-8111-111111111111','2026-12-18','Divergent bank',12000,'entrada','abababab-abab-4bab-8bab-abababababab'),
 ('33333333-3333-4333-8333-333333333333','b1111111-1111-4111-8111-111111111111','2026-12-18','Wrong direction bank',10000,'saída','abababab-abab-4bab-8bab-abababababab'),
 ('44444444-4444-4444-8444-444444444444','b1111111-1111-4111-8111-111111111111','2026-12-18','Allocated bank',10000,'entrada','abababab-abab-4bab-8bab-abababababab'),
 ('55555555-5555-4555-8555-555555555555','b1111111-1111-4111-8111-111111111111','2026-12-18','Rollback valid bank',10000,'entrada','abababab-abab-4bab-8bab-abababababab'),
 ('66666666-6666-4666-8666-666666666666','b1111111-1111-4111-8111-111111111111','2026-12-18','Rollback invalid bank',10000,'entrada','abababab-abab-4bab-8bab-abababababab'),
 ('77777777-7777-4777-8777-777777777777','b1111111-1111-4111-8111-111111111111','2026-12-18','Duplicate ERP bank',10000,'entrada','abababab-abab-4bab-8bab-abababababab'),
 ('88888888-8888-4888-8888-888888888888','b1111111-1111-4111-8111-111111111111','2026-12-18','Payable title bank',8000,'saída','abababab-abab-4bab-8bab-abababababab'),
 ('99999999-9999-4999-8999-999999999999','b1111111-1111-4111-8111-111111111111','2026-12-18','Receivable title bank',9000,'entrada','abababab-abab-4bab-8bab-abababababab')
on conflict (id) do nothing;

insert into public.erp_movements
 (id, organization_id, snapshot_id, movement_date, description, amount_minor, direction, document_number)
values
 ('a1111111-1111-4111-8111-111111111111','b1111111-1111-4111-8111-111111111111','c1111111-1111-4111-8111-111111111111','2026-12-18','Exact ERP',10000,'entrada','EXACT'),
 ('a2222222-2222-4222-8222-222222222222','b1111111-1111-4111-8111-111111111111','c1111111-1111-4111-8111-111111111111','2026-12-18','Divergent ERP',11000,'entrada','DIVERGENT'),
 ('a3333333-3333-4333-8333-333333333333','b1111111-1111-4111-8111-111111111111','c1111111-1111-4111-8111-111111111111','2026-12-18','Direction ERP',10000,'entrada','DIRECTION'),
 ('a4444444-4444-4444-8444-444444444444','b1111111-1111-4111-8111-111111111111','c1111111-1111-4111-8111-111111111111','2026-12-18','Allocation ERP',10000,'entrada','ALLOC'),
 ('a5555555-5555-4555-8555-555555555555','b1111111-1111-4111-8111-111111111111','c1111111-1111-4111-8111-111111111111','2026-12-18','Rollback ERP',10000,'entrada','ROLLBACK'),
 ('a6666666-6666-4666-8666-666666666666','b2222222-2222-4222-8222-222222222222','c2222222-2222-4222-8222-222222222222','2026-12-18','Foreign ERP',10000,'entrada','FOREIGN'),
 ('a7777777-7777-4777-8777-777777777777','b1111111-1111-4111-8111-111111111111','c1111111-1111-4111-8111-111111111111','2026-12-18','Wrong direction for rollback',10000,'saída','ROLLBACK-WRONG-DIRECTION')
on conflict (id) do nothing;

insert into public.payable_titles
 (id, organization_id, supplier_name, document_number, due_date, amount_minor, paid_amount_minor, status)
values
 ('d1111111-1111-4111-8111-111111111111','b1111111-1111-4111-8111-111111111111','Fornecedor Teste','PAG-TEST-01','2026-12-18',8000,8000,'paid')
on conflict (id) do nothing;

insert into public.receivable_titles
 (id, organization_id, document_number, customer_name, amount_minor, paid_amount_minor, due_date, status)
values
 ('e1111111-1111-4111-8111-111111111111','b1111111-1111-4111-8111-111111111111','REC-TEST-01','Cliente Teste',9000,9000,'2026-12-18','baixado')
on conflict (id) do nothing;

set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
select set_config('request.jwt.claim.sub','abababab-abab-4bab-8bab-abababababab',true);

select is(
 public.apply_reconciliation_decisions_trusted(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  '[{"financialRecordId":"11111111-1111-4111-8111-111111111111","erpMovementId":"a1111111-1111-4111-8111-111111111111","decisionType":"manual_match","counterpartLabel":"Exact ERP"}]'::jsonb
 ), 1, 'operator can confirm exact same-direction ERP evidence'
);

select is(
 (select status from public.financial_records where id='11111111-1111-4111-8111-111111111111'),
 'conciliado', 'record status reflects the registered match decision'
);

select is(
 (select count(*)::int from public.settlements where financial_record_id='11111111-1111-4111-8111-111111111111')
 + (select count(*)::int from public.payable_payment_allocations where financial_record_id='11111111-1111-4111-8111-111111111111'),
 0, 'decision does not create a settlement or payment allocation'
);

select throws_ok(
 $$select public.apply_reconciliation_decisions_trusted(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  '[{"financialRecordId":"22222222-2222-4222-8222-222222222222","erpMovementId":"a2222222-2222-4222-8222-222222222222","decisionType":"manual_match"}]'::jsonb
 )$$, '42501', null, 'operator cannot approve a divergent match'
);

select is(
 public.apply_reconciliation_decisions_trusted(
  'acacacac-acac-4cac-8cac-acacacacacac','b1111111-1111-4111-8111-111111111111',
  '[{"financialRecordId":"22222222-2222-4222-8222-222222222222","erpMovementId":"a2222222-2222-4222-8222-222222222222","decisionType":"manual_match","justification":"Divergência validada pela diretoria"}]'::jsonb
 ), 1, 'admin can approve a divergent match with justification'
);

select throws_ok(
 $$select public.apply_reconciliation_decisions_trusted(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  '[{"financialRecordId":"33333333-3333-4333-8333-333333333333","erpMovementId":"a3333333-3333-4333-8333-333333333333","decisionType":"manual_match"}]'::jsonb
 )$$, '22023', null, 'direction mismatch is rejected'
);

select throws_ok(
 $$select public.apply_reconciliation_decisions_trusted(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  '[{"financialRecordId":"77777777-7777-4777-8777-777777777777","erpMovementId":"a6666666-6666-4666-8666-666666666666","decisionType":"manual_match"}]'::jsonb
 )$$, 'P0002', null, 'cross-tenant ERP movement is not visible to the decision'
);

select throws_ok(
 $$select public.apply_reconciliation_decisions_trusted(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  '[{"financialRecordId":"33333333-3333-4333-8333-333333333333","decisionType":"manual_match"}]'::jsonb
 )$$, '22023', null, 'match without typed ERP movement is rejected'
);

select throws_ok(
 $$select public.apply_reconciliation_decisions_trusted(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  '[{"financialRecordId":"77777777-7777-4777-8777-777777777777","erpMovementId":"a1111111-1111-4111-8111-111111111111","decisionType":"manual_match"}]'::jsonb
 )$$, '23505', null, 'an ERP movement cannot be associated with a second active bank record'
);

select is(
 public.apply_reconciliation_decisions_trusted(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  '[{"financialRecordId":"44444444-4444-4444-8444-444444444444","erpMovementId":"a4444444-4444-4444-8444-444444444444","decisionType":"manual_match"}]'::jsonb
 ), 1, 'allocation fixture has a persisted active reconciliation decision'
);

insert into public.settlements
 (organization_id, document_number, customer_name, amount_minor, settlement_date, status, created_by, financial_record_id, observation)
values
 ('b1111111-1111-4111-8111-111111111111','ALLOC-TEST','Fixture allocation',10000,'2026-12-18','confirmada','abababab-abab-4bab-8bab-abababababab','44444444-4444-4444-8444-444444444444','pgtap active allocation');

select throws_ok(
 $$select public.apply_reconciliation_decisions_trusted(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  '[{"financialRecordId":"44444444-4444-4444-8444-444444444444","decisionType":"unmatch"}]'::jsonb
 )$$, '23505', null, 'unmatch is blocked while a settlement allocation is active'
);

select is(
 public.apply_reconciliation_decisions_trusted(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  '[{"financialRecordId":"11111111-1111-4111-8111-111111111111","decisionType":"unmatch"}]'::jsonb
 ), 1, 'unmatch appends a reversal event when no allocation is active'
);

select is(
 (select decision_type from public.reconciliation_decisions
   where financial_record_id='11111111-1111-4111-8111-111111111111'
   order by decision_sequence desc limit 1),
 'unmatch', 'latest history entry records the unmatch transition'
);

select is(
 (select status from public.financial_records where id='11111111-1111-4111-8111-111111111111'),
 'pendente', 'unmatch reversal returns the record status to pendente'
);

select throws_ok(
 $$select public.apply_reconciliation_decisions_trusted(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  '[{"financialRecordId":"55555555-5555-4555-8555-555555555555","erpMovementId":"a5555555-5555-4555-8555-555555555555","decisionType":"manual_match"},{"financialRecordId":"66666666-6666-4666-8666-666666666666","erpMovementId":"a7777777-7777-4777-8777-777777777777","decisionType":"manual_match"}]'::jsonb
 )$$, '22023', null, 'a failure in a later batch item rolls back earlier decisions'
);

select is(
 (select count(*)::int from public.reconciliation_decisions
   where financial_record_id='55555555-5555-4555-8555-555555555555'),
 0, 'failed batch leaves no partial decision rows'
);

select is(
 (select count(*)::int from public.audit_events
   where organization_id='b1111111-1111-4111-8111-111111111111'
     and event_type='reconciliation.decision'),
 4, 'only successful transactions append audit events'
);

select ok(
 has_function_privilege('service_role','public.apply_reconciliation_decisions_trusted(uuid,uuid,jsonb)','EXECUTE')
 and not has_function_privilege('authenticated','public.apply_reconciliation_decisions_trusted(uuid,uuid,jsonb)','EXECUTE')
 and not has_function_privilege('anon','public.apply_reconciliation_decisions_trusted(uuid,uuid,jsonb)','EXECUTE'),
 'only the trusted backend role can execute the privileged RPC'
);

select ok(
 exists (
  select 1 from information_schema.columns
   where table_schema='public' and table_name='reconciliation_decisions'
     and column_name='erp_movement_id' and data_type='uuid'
 ) and exists (
  select 1 from information_schema.columns
   where table_schema='public' and table_name='reconciliation_decisions'
     and column_name='decision_sequence' and data_type='bigint'
 ),
 'typed ERP evidence and ordered decision history are persisted'
);

select is(
 public.apply_reconciliation_decisions_trusted(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  '[{"financialRecordId":"88888888-8888-4888-8888-888888888888","erpEvidenceId":"d1111111-1111-4111-8111-111111111111","erpEvidenceType":"payable_title","decisionType":"manual_match"}]'::jsonb
 ), 1, 'operator can confirm an exact payable-title evidence match'
);

select is(
 (select payable_title_id from public.reconciliation_decisions
   where financial_record_id='88888888-8888-4888-8888-888888888888'
   order by decision_sequence desc limit 1),
 'd1111111-1111-4111-8111-111111111111'::uuid,
 'payable title evidence is stored as a typed foreign reference'
);

select is(
 public.apply_reconciliation_decisions_trusted(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  '[{"financialRecordId":"99999999-9999-4999-8999-999999999999","erpEvidenceId":"e1111111-1111-4111-8111-111111111111","erpEvidenceType":"receivable_title","decisionType":"manual_match"}]'::jsonb
 ), 1, 'operator can confirm an exact receivable-title evidence match'
);

select is(
 (select status from public.receivable_titles where id='e1111111-1111-4111-8111-111111111111'),
 'baixado',
 'reconciliation decision does not mutate the ERP title settlement status'
);

select is(
 (select status from public.financial_records where id='99999999-9999-4999-8999-999999999999'),
 'conciliado', 'title-evidence conference decision marks the movement conciliado without a settlement'
);

select * from finish();
rollback;
