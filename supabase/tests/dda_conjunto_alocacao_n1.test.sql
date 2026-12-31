begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

-- DDA N:1 com título aberto: alocação transacional do conjunto.
-- Exato ao centavo, atômico, idempotente, anti dupla baixa/reuso,
-- conferência de liquidado separada, retorno só com baixa executada.
-- Dados sintéticos em transação com rollback: nenhuma baixa real.
select plan(21);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_user_meta_data)
values
 ('abababab-abab-4bab-8bab-abababababab','00000000-0000-0000-0000-000000000000','authenticated','authenticated','dda-operator@test.invalid','',now(),now(),now(),'{"full_name":"Operadora DDA QA"}'::jsonb),
 ('acacacac-acac-4cac-8cac-acacacacacac','00000000-0000-0000-0000-000000000000','authenticated','authenticated','dda-viewer@test.invalid','',now(),now(),now(),'{"full_name":"Viewer DDA QA"}'::jsonb)
on conflict (id) do nothing;

insert into public.organizations (id, legal_name, display_name, slug)
values ('b2222222-2222-4222-8222-222222222222','DDA N1 QA Ltda','DDA N1 QA','dda_n1_qa')
on conflict (id) do nothing;

insert into public.organization_memberships (organization_id,user_id,role)
values
 ('b2222222-2222-4222-8222-222222222222','abababab-abab-4bab-8bab-abababababab','operator'),
 ('b2222222-2222-4222-8222-222222222222','acacacac-acac-4cac-8cac-acacacacacac','viewer')
on conflict do nothing;

insert into public.financial_records
 (id, organization_id, transaction_date, description, amount_minor, direction, created_by)
values
 -- Misto: 4000 liquidado + 6000 aberto + 5000 aberto = 15000
 ('11111111-2222-4222-8222-222222222222','b2222222-2222-4222-8222-222222222222','2026-12-18','PAGAMENTO DE BOLETO DDA',15000,'saída','abababab-abab-4bab-8bab-abababababab'),
 -- Só abertos: 7000 + 3000 = 10000
 ('22222222-2222-4222-8222-222222222222','b2222222-2222-4222-8222-222222222222','2026-12-18','PAGAMENTO DE BOLETO DDA',10000,'saída','abababab-abab-4bab-8bab-abababababab'),
 -- Só liquidados: conferência separada, não baixa aqui
 ('33333333-2222-4222-8222-222222222222','b2222222-2222-4222-8222-222222222222','2026-12-18','PAGAMENTO DE BOLETO DDA',9000,'saída','abababab-abab-4bab-8bab-abababababab'),
 -- Divergente por 1 centavo
 ('44444444-2222-4222-8222-222222222222','b2222222-2222-4222-8222-222222222222','2026-12-18','PAGAMENTO DE BOLETO DDA',10001,'saída','abababab-abab-4bab-8bab-abababababab'),
 -- Não-DDA
 ('55555555-2222-4222-8222-222222222222','b2222222-2222-4222-8222-222222222222','2026-12-18','PIX ENVIADO FORNECEDOR',10000,'saída','abababab-abab-4bab-8bab-abababababab'),
 -- Reuso do título já baixado no conjunto misto
 ('66666666-2222-4222-8222-222222222222','b2222222-2222-4222-8222-222222222222','2026-12-18','PAGAMENTO DE BOLETO DDA',6000,'saída','abababab-abab-4bab-8bab-abababababab'),
 ('77777777-2222-4222-8222-222222222222','b2222222-2222-4222-8222-222222222222','2026-12-18','PIX ENVIADO OUTRO',4000,'saída','abababab-abab-4bab-8bab-abababababab')
on conflict (id) do nothing;

insert into public.payable_titles
 (id, organization_id, supplier_name, document_number, due_date, amount_minor, paid_amount_minor, balance_minor, status, source_system)
values
 ('d1111111-2222-4222-8222-222222222222','b2222222-2222-4222-8222-222222222222','Fornecedor Liquidado','DDA-LIQ-1','2026-12-18',4000,4000,0,'paid','omie_api'),
 ('d2222222-2222-4222-8222-222222222222','b2222222-2222-4222-8222-222222222222','Fornecedor Aberto Um','DDA-AB-1','2026-12-18',6000,0,6000,'open','omie_api'),
 ('d3333333-2222-4222-8222-222222222222','b2222222-2222-4222-8222-222222222222','Fornecedor Aberto Dois','DDA-AB-2','2026-12-18',5000,0,5000,'open','omie_api'),
 ('d4444444-2222-4222-8222-222222222222','b2222222-2222-4222-8222-222222222222','Fornecedor Aberto Três','DDA-AB-3','2026-12-18',7000,0,7000,'open','omie_api'),
 ('d5555555-2222-4222-8222-222222222222','b2222222-2222-4222-8222-222222222222','Fornecedor Aberto Quatro','DDA-AB-4','2026-12-18',3000,0,3000,'open','omie_api'),
 ('d6666666-2222-4222-8222-222222222222','b2222222-2222-4222-8222-222222222222','Fornecedor Liquidado Dois','DDA-LIQ-2','2026-12-18',9000,9000,0,'paid','omie_api'),
 ('d7777777-2222-4222-8222-222222222222','b2222222-2222-4222-8222-222222222222','Fornecedor Divergente','DDA-DIV-1','2026-12-18',10000,0,10000,'open','omie_api')
on conflict (id) do nothing;

set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
select set_config('request.jwt.claim.sub','abababab-abab-4bab-8bab-abababababab',true);

-- 1. Viewer não baixa conjunto.
select throws_ok(
 $$select public.confirm_dda_set_allocation(
  'acacacac-acac-4cac-8cac-acacacacacac','b2222222-2222-4222-8222-222222222222',
  '22222222-2222-4222-8222-222222222222',
  array['d4444444-2222-4222-8222-222222222222','d5555555-2222-4222-8222-222222222222']::uuid[],
  'dda-n1-chave-viewer-01','conjunto dda qa')$$,
 '42501', null, 'viewer cannot settle a DDA set');

-- 2. Divergência de 1 centavo não baixa nada.
select throws_ok(
 $$select public.confirm_dda_set_allocation(
  'abababab-abab-4bab-8bab-abababababab','b2222222-2222-4222-8222-222222222222',
  '44444444-2222-4222-8222-222222222222',
  array['d7777777-2222-4222-8222-222222222222']::uuid[],
  'dda-n1-chave-div-0001','conjunto dda qa')$$,
 '23514', null, 'one-cent divergence settles nothing');

-- 3. Movimento não-DDA recusado.
select throws_ok(
 $$select public.confirm_dda_set_allocation(
  'abababab-abab-4bab-8bab-abababababab','b2222222-2222-4222-8222-222222222222',
  '55555555-2222-4222-8222-222222222222',
  array['d4444444-2222-4222-8222-222222222222','d5555555-2222-4222-8222-222222222222']::uuid[],
  'dda-n1-chave-pix-0001','conjunto dda qa')$$,
 '22023', null, 'non-DDA movement is refused by the set allocation');

-- 4. Só liquidados não baixa aqui: conferência separada.
select throws_ok(
 $$select public.confirm_dda_set_allocation(
  'abababab-abab-4bab-8bab-abababababab','b2222222-2222-4222-8222-222222222222',
  '33333333-2222-4222-8222-222222222222',
  array['d6666666-2222-4222-8222-222222222222']::uuid[],
  'dda-n1-chave-liq-0001','conjunto dda qa')$$,
 '22023', null, 'settled-only set stays on the separate conference path');

-- 5. Conjunto misto executa: 2 baixas, 1 conferência no conjunto.
select is(
 (public.confirm_dda_set_allocation(
  'abababab-abab-4bab-8bab-abababababab','b2222222-2222-4222-8222-222222222222',
  '11111111-2222-4222-8222-222222222222',
  array['d1111111-2222-4222-8222-222222222222','d2222222-2222-4222-8222-222222222222','d3333333-2222-4222-8222-222222222222']::uuid[],
  'dda-n1-chave-misto-01','Conjunto DDA misto soma exata ao centavo') ->> 'created')::int,
 2, 'mixed DDA set executes one allocation per open title');

-- 6. Alocado = só abertos; conferido = liquidado.
select is(
 (select sum(amount_minor)::bigint from public.payable_payment_allocations
   where organization_id='b2222222-2222-4222-8222-222222222222'
     and financial_record_id='11111111-2222-4222-8222-222222222222'
     and status='confirmed' and reversed_at is null),
 11000::bigint, 'only open titles are allocated; settled part creates no allocation');

-- 7. Títulos abertos fecham; movimento concilia.
select is(
 (select count(*)::int from public.payable_titles
   where id in ('d2222222-2222-4222-8222-222222222222','d3333333-2222-4222-8222-222222222222')
     and status='paid' and balance_minor=0),
 2, 'open titles of the set are closed by the allocation');

select is(
 (select status from public.financial_records
   where id='11111111-2222-4222-8222-222222222222'),
 'conciliado', 'DDA movement is reconciled by the set decision');

-- 8. Decisão do conjunto guarda todos os títulos (trava de reuso).
select is(
 (select jsonb_array_length(evidence_title_ids) from public.reconciliation_decisions
   where organization_id='b2222222-2222-4222-8222-222222222222'
     and financial_record_id='11111111-2222-4222-8222-222222222222'
   order by decision_sequence desc limit 1),
 3, 'set decision records every title of the set');

-- 9. Auditoria com ator nomeado.
select is(
 (select metadata->>'actorName' from public.audit_events
   where organization_id='b2222222-2222-4222-8222-222222222222'
     and event_type='dda_set_allocation.confirmed'
   order by id desc limit 1),
 'Operadora DDA QA', 'audit event names the actor');

-- 10. Retry idêntico é idempotente, sem duplicar alocação.
select is(
 (public.confirm_dda_set_allocation(
  'abababab-abab-4bab-8bab-abababababab','b2222222-2222-4222-8222-222222222222',
  '11111111-2222-4222-8222-222222222222',
  array['d1111111-2222-4222-8222-222222222222','d2222222-2222-4222-8222-222222222222','d3333333-2222-4222-8222-222222222222']::uuid[],
  'dda-n1-chave-misto-01','Conjunto DDA misto soma exata ao centavo') ->> 'idempotent')::boolean,
 true, 'identical retry is idempotent over the active set allocation');

select is(
 (select count(*)::int from public.payable_payment_allocations
   where organization_id='b2222222-2222-4222-8222-222222222222'
     and financial_record_id='11111111-2222-4222-8222-222222222222'
     and status='confirmed' and reversed_at is null),
 2, 'idempotent retry creates no duplicate allocation');

-- 11. Mesma chave em outro conjunto é conflito nomeado.
select throws_ok(
 $$select public.confirm_dda_set_allocation(
  'abababab-abab-4bab-8bab-abababababab','b2222222-2222-4222-8222-222222222222',
  '22222222-2222-4222-8222-222222222222',
  array['d4444444-2222-4222-8222-222222222222','d5555555-2222-4222-8222-222222222222']::uuid[],
  'dda-n1-chave-misto-01','conjunto dda qa')$$,
 '23505', null, 'idempotency key reused on another set conflicts');

-- 12. Título baixado no conjunto não reusa em outro movimento DDA.
select throws_ok(
 $$select public.confirm_dda_set_allocation(
  'abababab-abab-4bab-8bab-abababababab','b2222222-2222-4222-8222-222222222222',
  '66666666-2222-4222-8222-222222222222',
  array['d2222222-2222-4222-8222-222222222222']::uuid[],
  'dda-n1-chave-reuso-01','conjunto dda qa')$$,
 '23505', null, 'title settled inside a set cannot be reused by another movement');

-- 13. Liquidado conferido no conjunto não confere outro movimento.
select throws_ok(
 $$select public.apply_reconciliation_decisions_trusted(
  'abababab-abab-4bab-8bab-abababababab','b2222222-2222-4222-8222-222222222222',
  '[{"financialRecordId":"77777777-2222-4222-8222-222222222222","erpEvidenceId":"d1111111-2222-4222-8222-222222222222","erpEvidenceType":"payable_title","decisionType":"manual_match"}]'::jsonb
 )$$, '23505', null, 'settled title conferenced inside a set cannot conference another movement');

-- 14. Conjunto só de abertos executa e fecha os dois.
select is(
 (public.confirm_dda_set_allocation(
  'abababab-abab-4bab-8bab-abababababab','b2222222-2222-4222-8222-222222222222',
  '22222222-2222-4222-8222-222222222222',
  array['d4444444-2222-4222-8222-222222222222','d5555555-2222-4222-8222-222222222222']::uuid[],
  'dda-n1-chave-abertos1','Conjunto DDA só abertos soma exata') ->> 'allocatedMinor')::bigint,
 10000::bigint, 'open-only DDA set allocates the full movement amount');

-- 15. Segundo conjunto no mesmo movimento (chave nova) bloqueia.
select throws_ok(
 $$select public.confirm_dda_set_allocation(
  'abababab-abab-4bab-8bab-abababababab','b2222222-2222-4222-8222-222222222222',
  '22222222-2222-4222-8222-222222222222',
  array['d4444444-2222-4222-8222-222222222222','d5555555-2222-4222-8222-222222222222']::uuid[],
  'dda-n1-chave-abertos2','conjunto dda qa')$$,
 '23514', null, 'already reconciled movement cannot settle a second set');

-- 16. Retorno Omie: só baixas executadas dos abertos, uma por título;
-- liquidado do conjunto misto não gera alocação (logo, não gera linha).
select is(
 (select count(*)::int from public.payable_payment_allocations
   where organization_id='b2222222-2222-4222-8222-222222222222'
     and status='confirmed' and reversed_at is null),
 4, 'return source holds exactly the executed open-title allocations');

select is(
 (select count(*)::int from public.payable_payment_allocations
   where organization_id='b2222222-2222-4222-8222-222222222222'
     and payable_title_id='d1111111-2222-4222-8222-222222222222'),
 0, 'settled title of the set never becomes a return row');

-- 17. Desfazer decisão com alocação ativa bloqueia (reversão primeiro).
select throws_ok(
 $$select public.apply_reconciliation_decisions_trusted(
  'abababab-abab-4bab-8bab-abababababab','b2222222-2222-4222-8222-222222222222',
  '[{"financialRecordId":"11111111-2222-4222-8222-222222222222","decisionType":"unmatch"}]'::jsonb
 )$$, '23505', null, 'unmatch is blocked while set allocations are active');

-- 18. Título aberto fora da organização não entra (isolamento).
select throws_ok(
 $$select public.confirm_dda_set_allocation(
  'abababab-abab-4bab-8bab-abababababab','b2222222-2222-4222-8222-222222222222',
  '44444444-2222-4222-8222-222222222222',
  array['d9999999-2222-4222-8222-222222222222']::uuid[],
  'dda-n1-chave-fora-001','conjunto dda qa')$$,
 'P0002', null, 'title outside the organization is not found');

select * from finish();
rollback;
