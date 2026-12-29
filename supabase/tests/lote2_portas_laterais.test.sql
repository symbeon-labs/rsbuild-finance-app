begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

-- Lote 2 auditoria 2026-12-28: portas laterais.
-- Manual fechado em workspace Omie (RPC + trigger), origem forjada
-- recusada/forçada, proveniência imutável para usuário, sync
-- (service_role) intacto.
select plan(14);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values ('b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','lote2-operator@test.invalid','',now(),now(),now())
on conflict (id) do nothing;

insert into public.organizations (id, legal_name, display_name, slug)
values
 ('b2222222-2222-4222-8222-222222222222','Lote2 QA Ltda','Lote2 QA','lote2_qa'),
 ('b3333333-3333-4333-8333-333333333333','Lote2 Manual Ltda','Lote2 Manual','lote2_manual')
on conflict (id) do nothing;

insert into public.organization_memberships (organization_id,user_id,role)
values
 ('b2222222-2222-4222-8222-222222222222','b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2','operator'),
 ('b3333333-3333-4333-8333-333333333333','b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2','operator')
on conflict do nothing;

select is(public.is_omie_workspace('b2222222-2222-4222-8222-222222222222'), true,
  'qa slug is an Omie workspace');
select is(public.is_omie_workspace('b3333333-3333-4333-8333-333333333333'), false,
  'plain slug without credentials is not an Omie workspace');

-- Usuário autenticado (JWT com sub, role authenticated).
select set_config('request.jwt.claim.role','authenticated',true);
select set_config('request.jwt.claim.sub','b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2',true);

-- 1. RPC de importação manual recusada em workspace Omie, mesmo com
--    sourceSystem forjado no payload.
select throws_ok(
 $$select public.import_financial_titles(
  'b2222222-2222-4222-8222-222222222222',
  '[{"documentNumber":"DOC-1","customerName":"Cliente","amount":100,"dueDate":"2026-12-20","sourceSystem":"omie_api"}]'::jsonb
 )$$, '42501', null, 'manual title import RPC is closed in Omie workspace');

-- 2. Fora de workspace Omie importa, mas origem é forçada no banco.
select is(
 (public.import_financial_titles(
  'b3333333-3333-4333-8333-333333333333',
  '[{"documentNumber":"DOC-2","customerName":"Cliente Manual","amount":100,"dueDate":"2026-12-20","sourceSystem":"omie_api","sourceReference":"omie:123"}]'::jsonb
 ) ->> 'insertedReceivableCount')::int, 1,
 'manual import outside Omie workspace still works');
select is(
 (select source_system || '|' || source_reference from public.receivable_titles
   where organization_id = 'b3333333-3333-4333-8333-333333333333' and document_number = 'DOC-2'),
 'manual_import|manual_import:omie:123',
 'forged sourceSystem is forced to manual_import with namespaced reference');

-- 3. Trigger: insert direto manual em workspace Omie recusado.
select throws_ok(
 $$insert into public.receivable_titles
   (organization_id, document_number, customer_name, amount_minor, due_date, status, source_system)
   values ('b2222222-2222-4222-8222-222222222222','DOC-3','Cliente',10000,'2026-12-20','pendente','manual_import')$$,
 '42501', null, 'direct manual title insert is closed in Omie workspace');

-- 4. Trigger: forjar omie_api fora de workspace Omie recusado.
select throws_ok(
 $$insert into public.payable_titles
   (organization_id, supplier_name, document_number, due_date, amount_minor, status, source_system)
   values ('b3333333-3333-4333-8333-333333333333','Fornecedor','DOC-4','2026-12-20',10000,'open','omie_api')$$,
 '42501', null, 'user cannot forge omie_api origin');

-- 5. Constraint: proveniência fora da lista fechada recusada até para
--    service_role.
select set_config('request.jwt.claim.role','service_role',true);
select throws_ok(
 $$insert into public.receivable_titles
   (organization_id, document_number, customer_name, amount_minor, due_date, status, source_system)
   values ('b3333333-3333-4333-8333-333333333333','DOC-5','Cliente',10000,'2026-12-20','pendente','planilha_do_operador')$$,
 '23514', null, 'source_system outside the closed provenance list is refused');

-- 6. Sync (service_role) grava omie_api em workspace Omie normalmente.
select lives_ok(
 $$insert into public.receivable_titles
   (id, organization_id, document_number, customer_name, amount_minor, due_date, status, source_system)
   values ('e2222222-2222-4222-8222-222222222222','b2222222-2222-4222-8222-222222222222','DOC-SYNC','Cliente Omie',10000,'2026-12-20','pendente','omie_api')$$,
 'Omie sync insert as service_role still works');

-- 7. Usuário não altera proveniência de título sincronizado.
select set_config('request.jwt.claim.role','authenticated',true);
select throws_ok(
 $$update public.receivable_titles set source_system = 'manual_import'
   where id = 'e2222222-2222-4222-8222-222222222222'$$,
 '42501', null, 'user cannot rewrite title provenance');

-- 8. Snapshot ERP manual: fechado em workspace Omie, rótulo forçado fora.
select throws_ok(
 $$insert into public.erp_snapshots (organization_id, source_label, record_count, created_by)
   values ('b2222222-2222-4222-8222-222222222222','Omie produtos',1,'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2')$$,
 '42501', null, 'manual ERP snapshot is closed in Omie workspace');
insert into public.erp_snapshots (organization_id, source_label, record_count, created_by)
values ('b3333333-3333-4333-8333-333333333333','Importação CSV Omie',1,'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2');
select is(
 (select source_label from public.erp_snapshots
   where organization_id = 'b3333333-3333-4333-8333-333333333333'),
 'manual_import', 'forged ERP source label is forced to manual_import');

-- 9. Movimento ERP manual em workspace Omie recusado (mesmo colado num
--    snapshot de sincronização existente).
select set_config('request.jwt.claim.role','service_role',true);
insert into public.erp_snapshots (id, organization_id, source_label, record_count, created_by)
values ('f2222222-2222-4222-8222-222222222222','b2222222-2222-4222-8222-222222222222','Omie produtos',1,'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2');
select set_config('request.jwt.claim.role','authenticated',true);
select throws_ok(
 $$insert into public.erp_movements
   (organization_id, snapshot_id, movement_date, description, amount_minor, direction)
   values ('b2222222-2222-4222-8222-222222222222','f2222222-2222-4222-8222-222222222222','2026-12-20','Movimento forjado',10000,'entrada')$$,
 '42501', null, 'manual ERP movement is closed in Omie workspace');

-- 10. Constraint de rótulo: fora da lista fechada recusado.
select set_config('request.jwt.claim.role','service_role',true);
select throws_ok(
 $$insert into public.erp_snapshots (organization_id, source_label, record_count, created_by)
   values ('b3333333-3333-4333-8333-333333333333','planilha solta',1,'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2')$$,
 '23514', null, 'erp snapshot label outside the closed list is refused');

select * from finish();
rollback;
