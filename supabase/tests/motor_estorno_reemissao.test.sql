begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

-- Motor lote estorno/reemissão: conjunto unitário liquidado confere,
-- movimento não pendente não decide, baixa manual respeita conferência,
-- estorno desfaz componentes da linha e re-baixa pós-exportação herda
-- a marca já-exportado (reemissão só com regerar explícito).
select plan(14);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values
 ('bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbcbc','00000000-0000-0000-0000-000000000000','authenticated','authenticated','estorno-operator@test.invalid','',now(),now(),now()),
 ('bdbdbdbd-bdbd-4dbd-8dbd-bdbdbdbdbdbd','00000000-0000-0000-0000-000000000000','authenticated','authenticated','estorno-admin@test.invalid','',now(),now(),now())
on conflict (id) do nothing;

insert into public.organizations (id, legal_name, display_name, slug)
values ('c2222222-2222-4222-8222-222222222222','Estorno QA Ltda','Estorno QA','estorno_qa')
on conflict (id) do nothing;

insert into public.organization_memberships (organization_id,user_id,role)
values
 ('c2222222-2222-4222-8222-222222222222','bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbcbc','operator'),
 ('c2222222-2222-4222-8222-222222222222','bdbdbdbd-bdbd-4dbd-8dbd-bdbdbdbdbdbd','admin')
on conflict do nothing;

insert into public.financial_records
 (id, organization_id, transaction_date, description, amount_minor, direction, status, created_by)
values
 ('12121212-1212-4212-8212-121212121212','c2222222-2222-4222-8222-222222222222','2027-01-01','PAGAMENTO DE BOLETO DDA',8000,'saída','pendente','bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbcbc'),
 ('23232323-2323-4232-8232-232323232323','c2222222-2222-4222-8222-222222222222','2027-01-01','PIX RECEBIDO IGNORADO',5000,'entrada','pendente','bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbcbc'),
 ('34343434-3434-4343-8343-343434343434','c2222222-2222-4222-8222-222222222222','2027-01-01','PIX RECEBIDO CONFERIDO',6000,'entrada','pendente','bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbcbc'),
 ('45454545-4545-4454-8454-454545454545','c2222222-2222-4222-8222-222222222222','2027-01-01','PIX RECEBIDO COM JUROS',11000,'entrada','pendente','bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbcbc'),
 ('56565656-5656-4565-8565-565656565656','c2222222-2222-4222-8222-222222222222','2027-01-01','PIX RECEBIDO EXPORTADO',7000,'entrada','pendente','bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbcbc')
on conflict (id) do nothing;
-- Trigger de insert força status pendente; ignorado entra por update.
update public.financial_records set status='ignorado'
 where id='23232323-2323-4232-8232-232323232323';

insert into public.payable_titles
 (id, organization_id, supplier_name, document_number, due_date, amount_minor, paid_amount_minor, balance_minor, status, source_system)
values
 ('d1212121-2121-4212-8212-121212121212','c2222222-2222-4222-8222-222222222222','Fornecedor DDA Unitario','PAG-UNIT','2027-01-01',8000,8000,0,'paid','omie_api')
on conflict (id) do nothing;

insert into public.receivable_titles
 (id, organization_id, document_number, customer_name, amount_minor, paid_amount_minor, balance_minor, due_date, status, source_system)
values
 ('e1212121-2121-4212-8212-121212121212','c2222222-2222-4222-8222-222222222222','REC-IGN','Cliente Ignorado',5000,5000,0,'2027-01-01','baixado','omie_api'),
 ('e2323232-3232-4232-8232-232323232323','c2222222-2222-4222-8222-222222222222','REC-CONF','Cliente Conferido',6000,6000,0,'2027-01-01','baixado','omie_api'),
 ('e3434343-4343-4343-8343-343434343434','c2222222-2222-4222-8222-222222222222','REC-JUROS','Cliente Juros',10000,0,10000,'2027-01-01','pendente','omie_api'),
 ('e4545454-5454-4454-8454-454545454545','c2222222-2222-4222-8222-222222222222','REC-EXP','Cliente Exportado',7000,0,7000,'2027-01-01','pendente','omie_api')
on conflict (id) do nothing;

set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
select set_config('request.jwt.claim.sub','bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbcbc',true);

-- 1. Conjunto unitário liquidado (DDA de um boleto só) confere.
select is(
 public.apply_reconciliation_decisions_trusted(
  'bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbcbc','c2222222-2222-4222-8222-222222222222',
  '[{"financialRecordId":"12121212-1212-4212-8212-121212121212","erpEvidenceId":"d1212121-2121-4212-8212-121212121212","erpEvidenceType":"payable_title","evidenceTitleIds":["d1212121-2121-4212-8212-121212121212"],"decisionType":"manual_match","justification":"Conjunto DDA unitario liquidado exato"}]'::jsonb
 ), 1, 'unitary settled DDA set conferences as a set of one');

-- 2. Movimento ignorado não aceita conferência por cima.
select throws_ok(
 $$select public.apply_reconciliation_decisions_trusted(
  'bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbcbc','c2222222-2222-4222-8222-222222222222',
  '[{"financialRecordId":"23232323-2323-4232-8232-232323232323","erpEvidenceId":"e1212121-2121-4212-8212-121212121212","erpEvidenceType":"receivable_title","decisionType":"manual_match"}]'::jsonb
 )$$, '23514', null, 'ignored movement cannot receive a conference decision');

-- 3. Baixa manual não baixa título com conferência ativa (mesmo que a
-- sincronização o tenha reaberto depois de conferido).
select public.apply_reconciliation_decisions_trusted(
  'bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbcbc','c2222222-2222-4222-8222-222222222222',
  '[{"financialRecordId":"34343434-3434-4343-8343-343434343434","erpEvidenceId":"e2323232-3232-4232-8232-232323232323","erpEvidenceType":"receivable_title","decisionType":"manual_match"}]'::jsonb);
reset role;
update public.receivable_titles
   set status='pendente', paid_amount_minor=0, balance_minor=6000
 where id='e2323232-3232-4232-8232-232323232323';
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);

select throws_ok(
 $$select public.confirm_manual_settlement(
  'bdbdbdbd-bdbd-4dbd-8dbd-bdbdbdbdbdbd','c2222222-2222-4222-8222-222222222222',
  'e2323232-3232-4232-8232-232323232323','receivable',6000,'2027-01-01',
  'Baixa manual sobre titulo conferido','estorno-manual-chave-1')$$,
 '23505', null, 'manual settlement cannot settle a conferenced title');

-- 4-6. Baixa com composição grava componente na linha e no título.
select is(
 (public.confirm_bank_title_allocation(
  'bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbcbc','c2222222-2222-4222-8222-222222222222',
  'e3434343-4343-4343-8343-343434343434','receivable',
  array['45454545-4545-4454-8454-454545454545']::uuid[],
  'estorno-juros-chave-01','baixa com juros',1000,0,0) ->> 'created')::int,
 1, 'settlement with interest composition executes');

select is(
 (select interest_minor from public.settlements
   where organization_id='c2222222-2222-4222-8222-222222222222'
     and receivable_title_id='e3434343-4343-4343-8343-343434343434'
     and status='confirmada'),
 1000::bigint, 'interest component is stored on the settlement row');

select is(
 (select settlement_interest_minor from public.receivable_titles
   where id='e3434343-4343-4343-8343-343434343434'),
 1000::bigint, 'interest component is reflected on the title');

-- 7-8. Estorno desfaz o componente junto com o saldo.
select is(
 (public.reverse_bank_title_allocation(
  'bdbdbdbd-bdbd-4dbd-8dbd-bdbdbdbdbdbd','c2222222-2222-4222-8222-222222222222',
  'receivable',
  (select id from public.settlements
    where organization_id='c2222222-2222-4222-8222-222222222222'
      and receivable_title_id='e3434343-4343-4343-8343-343434343434'
      and status='confirmada'),
  'Estorno da baixa com juros justificado') ->> 'reversed')::boolean,
 true, 'reversal of composition settlement executes');

select is(
 (select coalesce(settlement_interest_minor,0)::text || ':' || balance_minor::text || ':' || status
    from public.receivable_titles
   where id='e3434343-4343-4343-8343-343434343434'),
 '0:10000:pendente', 'reversal removes the interest component and reopens the title');

-- 9-14. Exportar -> estornar -> re-baixar herda a marca; reemissão só
-- com regerar explícito.
select public.confirm_bank_title_allocation(
  'bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbcbc','c2222222-2222-4222-8222-222222222222',
  'e4545454-5454-4454-8454-454545454545','receivable',
  array['56565656-5656-4565-8565-565656565656']::uuid[],
  'estorno-export-chave-1','baixa exportada');

select is(
 (public.claim_omie_return_generation(
  'bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbcbc','c2222222-2222-4222-8222-222222222222',
  'receivable','omie:receivable',repeat('e',64),
  (select array['settlement:' || id::text] from public.settlements
    where organization_id='c2222222-2222-4222-8222-222222222222'
      and receivable_title_id='e4545454-5454-4454-8454-454545454545'
      and status='confirmada'),false) ->> 'claimed')::int,
 1, 'first generation claims the exported settlement');

select is(
 (public.reverse_bank_title_allocation(
  'bdbdbdbd-bdbd-4dbd-8dbd-bdbdbdbdbdbd','c2222222-2222-4222-8222-222222222222',
  'receivable',
  (select id from public.settlements
    where organization_id='c2222222-2222-4222-8222-222222222222'
      and receivable_title_id='e4545454-5454-4454-8454-454545454545'
      and status='confirmada'),
  'Estorno pos-exportacao justificado') ->> 'reversed')::boolean,
 true, 'exported settlement can still be reversed locally');

select is(
 (public.confirm_bank_title_allocation(
  'bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbcbc','c2222222-2222-4222-8222-222222222222',
  'e4545454-5454-4454-8454-454545454545','receivable',
  array['56565656-5656-4565-8565-565656565656']::uuid[],
  'estorno-export-chave-2','re-baixa pos-estorno') ->> 'created')::int,
 1, 're-settlement after reversal executes');

select is(
 (select count(*)::int from public.organization_exported_decisions e
   join public.settlements s
     on e.decision_key = 'settlement:' || s.id::text
  where e.organization_id='c2222222-2222-4222-8222-222222222222'
    and s.receivable_title_id='e4545454-5454-4454-8454-454545454545'
    and s.status='confirmada'),
 1, 're-settlement inherits the already-exported mark');

select throws_ok(
 $$select public.claim_omie_return_generation(
  'bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbcbc','c2222222-2222-4222-8222-222222222222',
  'receivable','omie:receivable',repeat('f',64),
  (select array['settlement:' || id::text] from public.settlements
    where organization_id='c2222222-2222-4222-8222-222222222222'
      and receivable_title_id='e4545454-5454-4454-8454-454545454545'
      and status='confirmada'),false)$$,
 '23505', null, 'reemission after reversal is refused without explicit regenerate');

select is(
 (public.claim_omie_return_generation(
  'bcbcbcbc-bcbc-4cbc-8cbc-bcbcbcbcbcbc','c2222222-2222-4222-8222-222222222222',
  'receivable','omie:receivable',repeat('f',64),
  (select array['settlement:' || id::text] from public.settlements
    where organization_id='c2222222-2222-4222-8222-222222222222'
      and receivable_title_id='e4545454-5454-4454-8454-454545454545'
      and status='confirmada'),true) ->> 'alreadyExported')::int,
 1, 'explicit scoped regenerate re-emits and reports already exported');

select * from finish();
rollback;
