begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;

select plan(14);

select has_column('public', 'organization_documents', 'bank_folder', 'banco da pasta persistido no documento');
select has_column('public', 'organization_documents', 'bank_mapping_status', 'estado de mapeamento persistido');
select has_table('public', 'organization_reconciliation_config', 'config da régua mora no servidor');
select ok(
  (select relrowsecurity from pg_class where relname = 'organization_reconciliation_config'),
  'RLS ligada na config da régua'
);
select ok(
  not has_table_privilege('anon', 'public.organization_reconciliation_config', 'SELECT'),
  'anon sem leitura da config da régua'
);

insert into public.organizations (id, legal_name, display_name, slug, execution_environment)
values ('f7511111-7111-4711-8711-711111111111', 'Lote5 QA', 'Lote5 QA', 'lote5_qa', 'qa')
on conflict (slug) do nothing;

-- Qualidade Omie: placeholder/categoria inventada/código cru não persistem.
insert into public.payable_titles
  (organization_id, supplier_name, document_number, due_date, amount_minor,
   category, bank_account, source_system, settlement_interest_minor, counterparty_code)
select id, 'Omie 12345', 'DOC-L5-1', '2027-01-10', 10000,
       'payable', '1816838587', 'omie_api', 0, 0
from public.organizations where slug = 'lote5_qa';

select is(
  (select supplier_name from public.payable_titles where document_number = 'DOC-L5-1'),
  null, 'placeholder Omie <código> não persiste como nome final');
select is(
  (select category from public.payable_titles where document_number = 'DOC-L5-1'),
  null, 'categoria inventada pelo lado vira null sinalizado');
select is(
  (select bank_account from public.payable_titles where document_number = 'DOC-L5-1'),
  null, 'conta em código cru não persiste como nome');
select is(
  (select settlement_interest_minor from public.payable_titles where document_number = 'DOC-L5-1'),
  null, 'juros 0 sem fonte vira null, não valor afirmado');
select is(
  (select counterparty_code from public.payable_titles where document_number = 'DOC-L5-1'),
  null, 'código 0 vira null');

-- Nome real e categoria nomeada sobrevivem ao trigger.
insert into public.receivable_titles
  (organization_id, document_number, customer_name, amount_minor, due_date,
   category, bank_account, source_system)
select id, 'DOC-L5-2', 'Cliente Real LTDA', 20000, '2027-01-15',
       'Vendas', 'Itaú · conta 1', 'omie_api'
from public.organizations where slug = 'lote5_qa';

select is(
  (select customer_name from public.receivable_titles where document_number = 'DOC-L5-2'),
  'Cliente Real LTDA', 'nome real preservado');
select is(
  (select category from public.receivable_titles where document_number = 'DOC-L5-2'),
  'Vendas', 'categoria nomeada preservada');

-- Documento extrato sem vínculo provado nasce não mapeado sinalizado,
-- nunca com pasta derivada do nome do arquivo.
insert into public.organization_documents
  (organization_id, document_type, original_filename, storage_path, media_type,
   file_size_bytes, file_sha256, financial_competence, financial_document_role)
select id, 'financial_support', 'ITAU_extrato.ofx',
       id::text || '/documents/f7511111-7111-4711-8711-711111111111/ITAU_extrato.ofx',
       'application/x-ofx', 100, repeat('a', 64), '2026-11-01', 'bank_statement'
from public.organizations where slug = 'lote5_qa';

select is(
  (select bank_mapping_status from public.organization_documents
   where original_filename = 'ITAU_extrato.ofx'),
  'unmapped', 'extrato sem vínculo provado é não mapeado sinalizado');
select is(
  (select bank_folder from public.organization_documents
   where original_filename = 'ITAU_extrato.ofx'),
  null, 'nome do arquivo nunca vira pasta na leitura/persistência');

select * from finish();
rollback;
