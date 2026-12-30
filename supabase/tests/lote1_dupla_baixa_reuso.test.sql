begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

-- Lote 1 auditoria 2026-12-28: dupla baixa / reuso.
-- Conferência só liquidado exato, unicidade ativa por título, agregado
-- fora, idempotência só ativa, re-baixa pós-reversão executa, marca
-- já-exportado por decisão fail-closed.
select plan(22);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
 ('abababab-abab-4bab-8bab-abababababab','00000000-0000-0000-0000-000000000000','authenticated','authenticated','lote1-operator@test.invalid','',now(),now(),now()),
 ('acacacac-acac-4cac-8cac-acacacacacac','00000000-0000-0000-0000-000000000000','authenticated','authenticated','lote1-admin@test.invalid','',now(),now(),now())
on conflict (id) do nothing;

insert into public.organizations (id, legal_name, display_name, slug)
values ('b1111111-1111-4111-8111-111111111111','Lote1 QA Ltda','Lote1 QA','lote1_qa')
on conflict (id) do nothing;

insert into public.organization_memberships (organization_id,user_id,role)
values
 ('b1111111-1111-4111-8111-111111111111','abababab-abab-4bab-8bab-abababababab','operator'),
 ('b1111111-1111-4111-8111-111111111111','acacacac-acac-4cac-8cac-acacacacacac','admin')
on conflict do nothing;

insert into public.financial_records
 (id, organization_id, transaction_date, description, amount_minor, direction, created_by)
values
 ('11111111-1111-4111-8111-111111111111','b1111111-1111-4111-8111-111111111111','2026-12-18','PIX RECEBIDO CLIENTE',10000,'entrada','abababab-abab-4bab-8bab-abababababab'),
 ('22222222-2222-4222-8222-222222222222','b1111111-1111-4111-8111-111111111111','2026-12-18','PIX RECEBIDO OUTRO',10000,'entrada','abababab-abab-4bab-8bab-abababababab'),
 ('33333333-3333-4333-8333-333333333333','b1111111-1111-4111-8111-111111111111','2026-12-18','PIX RECEBIDO ABERTO',7000,'entrada','abababab-abab-4bab-8bab-abababababab'),
 ('44444444-4444-4444-8444-444444444444','b1111111-1111-4111-8111-111111111111','2026-12-18','PIX RECEBIDO DIVERGENTE',9000,'entrada','abababab-abab-4bab-8bab-abababababab'),
 ('55555555-5555-4555-8555-555555555555','b1111111-1111-4111-8111-111111111111','2026-12-18','PAGAMENTO DE BOLETO DDA',15000,'saída','abababab-abab-4bab-8bab-abababababab'),
 ('66666666-6666-4666-8666-666666666666','b1111111-1111-4111-8111-111111111111','2026-12-18','RESUMO VENDAS CARTAO',10000,'entrada','abababab-abab-4bab-8bab-abababababab'),
 ('77777777-7777-4777-8777-777777777777','b1111111-1111-4111-8111-111111111111','2026-12-18','PIX RECEBIDO BAIXA',5000,'entrada','abababab-abab-4bab-8bab-abababababab'),
 ('88888888-8888-4888-8888-888888888888','b1111111-1111-4111-8111-111111111111','2026-12-18','PIX RECEBIDO SEGUNDO',5000,'entrada','abababab-abab-4bab-8bab-abababababab'),
 ('99999999-9999-4999-8999-999999999999','b1111111-1111-4111-8111-111111111111','2026-12-18','PAGAMENTO FORNECEDOR DDA ITEM',8000,'saída','abababab-abab-4bab-8bab-abababababab')
on conflict (id) do nothing;

insert into public.receivable_titles
 (id, organization_id, document_number, customer_name, amount_minor, paid_amount_minor, balance_minor, due_date, status, source_system)
values
 ('e1111111-1111-4111-8111-111111111111','b1111111-1111-4111-8111-111111111111','REC-LIQ','Cliente Liquidado',10000,10000,0,'2026-12-18','baixado','omie_api'),
 ('e2222222-2222-4222-8222-222222222222','b1111111-1111-4111-8111-111111111111','REC-ABERTO','Cliente Aberto',7000,0,7000,'2026-12-18','pendente','omie_api'),
 ('e3333333-3333-4333-8333-333333333333','b1111111-1111-4111-8111-111111111111','REC-BAIXA','Cliente Baixa',5000,0,5000,'2026-12-18','pendente','omie_api'),
 ('e4444444-4444-4444-8444-444444444444','b1111111-1111-4111-8111-111111111111','REC-OUTRO','Cliente Outro',5000,0,5000,'2026-12-18','pendente','omie_api'),
 ('e5555555-5555-4555-8555-555555555555','b1111111-1111-4111-8111-111111111111','REC-DIVERGENTE','Cliente Divergente',10000,10000,0,'2026-12-18','baixado','omie_api')
on conflict (id) do nothing;

insert into public.payable_titles
 (id, organization_id, supplier_name, document_number, due_date, amount_minor, paid_amount_minor, balance_minor, status, source_system)
values
 ('d1111111-1111-4111-8111-111111111111','b1111111-1111-4111-8111-111111111111','Fornecedor Um','PAG-DDA-1','2026-12-18',8000,8000,0,'paid','omie_api'),
 ('d2222222-2222-4222-8222-222222222222','b1111111-1111-4111-8111-111111111111','Fornecedor Dois','PAG-DDA-2','2026-12-18',7000,7000,0,'paid','omie_api'),
 ('d3333333-3333-4333-8333-333333333333','b1111111-1111-4111-8111-111111111111','Fornecedor Manual','PAG-MANUAL','2026-12-18',6000,0,6000,'open','omie_api')
on conflict (id) do nothing;

set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
select set_config('request.jwt.claim.sub','abababab-abab-4bab-8bab-abababababab',true);

-- 1. Conferência exata de liquidado registra.
select is(
 public.apply_reconciliation_decisions_trusted(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  '[{"financialRecordId":"11111111-1111-4111-8111-111111111111","erpEvidenceId":"e1111111-1111-4111-8111-111111111111","erpEvidenceType":"receivable_title","decisionType":"manual_match"}]'::jsonb
 ), 1, 'exact conference of settled title is registered');

-- 2. Mesmo título não confere um segundo movimento.
select throws_ok(
 $$select public.apply_reconciliation_decisions_trusted(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  '[{"financialRecordId":"22222222-2222-4222-8222-222222222222","erpEvidenceId":"e1111111-1111-4111-8111-111111111111","erpEvidenceType":"receivable_title","decisionType":"manual_match"}]'::jsonb
 )$$, '23505', null, 'same title cannot conference a second bank movement');

-- 3. Título aberto não confere (baixa é o caminho).
select throws_ok(
 $$select public.apply_reconciliation_decisions_trusted(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  '[{"financialRecordId":"33333333-3333-4333-8333-333333333333","erpEvidenceId":"e2222222-2222-4222-8222-222222222222","erpEvidenceType":"receivable_title","decisionType":"manual_match"}]'::jsonb
 )$$, '22023', null, 'open title cannot be conferenced');

-- 4. Divergente não confere nem com admin + justificativa.
select throws_ok(
 $$select public.apply_reconciliation_decisions_trusted(
  'acacacac-acac-4cac-8cac-acacacacacac','b1111111-1111-4111-8111-111111111111',
  '[{"financialRecordId":"44444444-4444-4444-8444-444444444444","erpEvidenceId":"e5555555-5555-4555-8555-555555555555","erpEvidenceType":"receivable_title","decisionType":"manual_match","justification":"Divergência validada pela diretoria"}]'::jsonb
 )$$, '22023', null, 'divergent conference is refused even for admin with justification');

-- 5. Agregado não casa título a título.
select throws_ok(
 $$select public.apply_reconciliation_decisions_trusted(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  '[{"financialRecordId":"66666666-6666-4666-8666-666666666666","erpEvidenceId":"e1111111-1111-4111-8111-111111111111","erpEvidenceType":"receivable_title","decisionType":"manual_match"}]'::jsonb
 )$$, '22023', null, 'aggregate movement cannot conference a single title');

-- 6. Conjunto DDA só liquidados somando exato confere o agregado.
select is(
 public.apply_reconciliation_decisions_trusted(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  '[{"financialRecordId":"55555555-5555-4555-8555-555555555555","erpEvidenceId":"d1111111-1111-4111-8111-111111111111","erpEvidenceType":"payable_title","evidenceTitleIds":["d1111111-1111-4111-8111-111111111111","d2222222-2222-4222-8222-222222222222"],"decisionType":"manual_match","justification":"Conjunto DDA liquidado soma exata"}]'::jsonb
 ), 1, 'settled DDA set summing exact conferences the aggregate movement');

-- 7. Título do conjunto não reusa em outra conferência.
select throws_ok(
 $$select public.apply_reconciliation_decisions_trusted(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  '[{"financialRecordId":"99999999-9999-4999-8999-999999999999","erpEvidenceId":"d1111111-1111-4111-8111-111111111111","erpEvidenceType":"payable_title","decisionType":"manual_match"}]'::jsonb
 )$$, '23505', null, 'title inside a conferenced set cannot be reused');

-- 8. Baixa vinculada executa.
select is(
 (public.confirm_bank_title_allocation(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  'e3333333-3333-4333-8333-333333333333','receivable',
  array['77777777-7777-4777-8777-777777777777']::uuid[],
  'lote1-baixa-chave-0001','baixa lote1') ->> 'created')::int,
 1, 'bank-backed settlement executes');

-- 9. Retry idêntico é idempotente de verdade (alocação ativa).
select is(
 (public.confirm_bank_title_allocation(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  'e3333333-3333-4333-8333-333333333333','receivable',
  array['77777777-7777-4777-8777-777777777777']::uuid[],
  'lote1-baixa-chave-0001','baixa lote1') ->> 'idempotent')::boolean,
 true, 'identical retry is idempotent over the active allocation');

-- 10. Mesma chave para outro título é conflito, nunca ok sem executar.
select throws_ok(
 $$select public.confirm_bank_title_allocation(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  'e4444444-4444-4444-8444-444444444444','receivable',
  array['88888888-8888-4888-8888-888888888888']::uuid[],
  'lote1-baixa-chave-0001','baixa lote1')$$,
 '23505', null, 'idempotency key reused for another title conflicts');

-- 11. Segundo movimento não baixa o título já fechado.
select throws_ok(
 $$select public.confirm_bank_title_allocation(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  'e3333333-3333-4333-8333-333333333333','receivable',
  array['88888888-8888-4888-8888-888888888888']::uuid[],
  'lote1-baixa-chave-0002','baixa lote1')$$,
 '23514', null, 'second movement cannot settle an already closed title');

-- 12. Título com baixa ativa não confere contra outro movimento.
select throws_ok(
 $$select public.apply_reconciliation_decisions_trusted(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  '[{"financialRecordId":"88888888-8888-4888-8888-888888888888","erpEvidenceId":"e3333333-3333-4333-8333-333333333333","erpEvidenceType":"receivable_title","decisionType":"manual_match"}]'::jsonb
 )$$, '23505', null, 'title with active local settlement cannot conference another movement');

-- 13. Reversão da baixa.
select is(
 (public.reverse_bank_title_allocation(
  'acacacac-acac-4cac-8cac-acacacacacac','b1111111-1111-4111-8111-111111111111',
  'receivable',
  (select id from public.settlements
    where organization_id='b1111111-1111-4111-8111-111111111111'
      and receivable_title_id='e3333333-3333-4333-8333-333333333333'
      and status='confirmada'),
  'Estorno lote1 para provar re-baixa') ->> 'reversed')::boolean,
 true, 'settlement reversal executes');

-- 14. Re-baixa pós-reversão com a MESMA chave executa de verdade.
select is(
 (public.confirm_bank_title_allocation(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  'e3333333-3333-4333-8333-333333333333','receivable',
  array['77777777-7777-4777-8777-777777777777']::uuid[],
  'lote1-baixa-chave-0001','re-baixa lote1') ->> 'created')::int,
 1, 're-settlement after reversal executes instead of false idempotent ok');

-- 15. Baixa manual executa; 16. retry idempotente ativo.
select is(
 (public.confirm_manual_settlement(
  'acacacac-acac-4cac-8cac-acacacacacac','b1111111-1111-4111-8111-111111111111',
  'd3333333-3333-4333-8333-333333333333','payable',6000,'2026-12-18',
  'Baixa manual lote1 justificada','lote1-manual-chave-01') ->> 'created')::int,
 1, 'manual settlement executes');

select is(
 (public.confirm_manual_settlement(
  'acacacac-acac-4cac-8cac-acacacacacac','b1111111-1111-4111-8111-111111111111',
  'd3333333-3333-4333-8333-333333333333','payable',6000,'2026-12-18',
  'Baixa manual lote1 justificada','lote1-manual-chave-01') ->> 'idempotent')::boolean,
 true, 'manual retry is idempotent over the active allocation');

-- 17. Reversão manual; 18. re-baixa manual mesma chave executa.
select is(
 (public.reverse_bank_title_allocation(
  'acacacac-acac-4cac-8cac-acacacacacac','b1111111-1111-4111-8111-111111111111',
  'payable',
  (select id from public.payable_payment_allocations
    where organization_id='b1111111-1111-4111-8111-111111111111'
      and payable_title_id='d3333333-3333-4333-8333-333333333333'
      and status='confirmed'),
  'Estorno manual lote1 justificado') ->> 'reversed')::boolean,
 true, 'manual allocation reversal executes');

select is(
 (public.confirm_manual_settlement(
  'acacacac-acac-4cac-8cac-acacacacacac','b1111111-1111-4111-8111-111111111111',
  'd3333333-3333-4333-8333-333333333333','payable',6000,'2026-12-18',
  'Re-baixa manual lote1 justificada','lote1-manual-chave-01') ->> 'created')::int,
 1, 'manual re-settlement after reversal executes');

-- 19. Geração reivindica decisões; 20. nova geração com antiga+ nova
-- sem regerar explícito derruba tudo; 21. a nova sozinha reivindica;
-- 22. regerar explícito da antiga é permitido e nomeado.
select is(
 (public.claim_omie_return_generation(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  'receivable','omie:receivable',repeat('a',64),
  array['settlement:lote1-a'],false) ->> 'claimed')::int,
 1, 'return generation claims its decisions');

select throws_ok(
 $$select public.claim_omie_return_generation(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  'receivable','omie:receivable',repeat('b',64),
  array['settlement:lote1-a','settlement:lote1-b'],false)$$,
 '23505', null, 'new generation never re-emits an already exported decision');

select is(
 (public.claim_omie_return_generation(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  'receivable','omie:receivable',repeat('c',64),
  array['settlement:lote1-b'],false) ->> 'claimed')::int,
 1, 'only the new decision is claimed after the blocked mixed generation');

select is(
 (public.claim_omie_return_generation(
  'abababab-abab-4bab-8bab-abababababab','b1111111-1111-4111-8111-111111111111',
  'receivable','omie:receivable',repeat('d',64),
  array['settlement:lote1-a'],true) ->> 'alreadyExported')::int,
 1, 'explicit regenerate is allowed and reports the already exported decision');

select * from finish();
rollback;
