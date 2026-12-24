-- Planilhas oficiais Omie (devolução) + filtro de extração — contrato
-- extração Omie v1.2 §6: campos que as planilhas Contas a Pagar/Receber
-- exigem e que a sincronização somente leitura passa a extrair.
-- PREPARADA, não aplicada automaticamente: aplicar antes de homologar a
-- geração no QA. O código tolera a ausência destas colunas (remove os
-- campos novos do upsert e sinaliza), então merge antes da migration
-- não quebra a sincronização — só não grava os campos novos.

alter table public.payable_titles
  add column if not exists registration_date date,
  add column if not exists forecast_date date,
  add column if not exists document_type_code text,
  add column if not exists counterparty_code bigint,
  add column if not exists category_code text,
  add column if not exists bank_account_code bigint,
  add column if not exists omie_observation text,
  add column if not exists settlement_interest_minor bigint,
  add column if not exists settlement_fine_minor bigint,
  add column if not exists settlement_discount_minor bigint,
  add column if not exists settlement_observation text;

alter table public.receivable_titles
  add column if not exists registration_date date,
  add column if not exists forecast_date date,
  add column if not exists document_type_code text,
  add column if not exists counterparty_code bigint,
  add column if not exists category_code text,
  add column if not exists bank_account_code bigint,
  add column if not exists omie_observation text,
  add column if not exists settlement_interest_minor bigint,
  add column if not exists settlement_fine_minor bigint,
  add column if not exists settlement_discount_minor bigint,
  add column if not exists settlement_observation text,
  add column if not exists installment_number integer,
  add column if not exists installment_count integer;

comment on column public.payable_titles.registration_date is
  'Data de Registro do título no Omie (data_registro/data_entrada). Obrigatório na planilha oficial; nunca substituída pela emissão.';
comment on column public.receivable_titles.registration_date is
  'Data de Registro do título no Omie (data_registro/data_entrada). Obrigatório na planilha oficial; nunca substituída pela emissão.';
comment on column public.payable_titles.omie_observation is
  'Observação do título lida com exibir_obs=S. Leitura apenas; escrita é decisão separada.';
comment on column public.receivable_titles.omie_observation is
  'Observação do título lida com exibir_obs=S. Leitura apenas; escrita é decisão separada.';
