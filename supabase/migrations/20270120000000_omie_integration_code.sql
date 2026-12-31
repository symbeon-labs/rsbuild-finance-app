-- Código de Integração real do título Omie (codigo_lancamento_integracao).
-- source_reference continua sendo o codigo_lancamento_omie interno e não
-- pode ocupar a coluna B da planilha oficial como se fosse chave externa.
alter table public.payable_titles
  add column if not exists integration_code text;
alter table public.receivable_titles
  add column if not exists integration_code text;

comment on column public.payable_titles.integration_code is
  'codigo_lancamento_integracao do Omie; null honesto quando o título não tem código externo.';
comment on column public.receivable_titles.integration_code is
  'codigo_lancamento_integracao do Omie; null honesto quando o título não tem código externo.';
