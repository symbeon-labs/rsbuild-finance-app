-- Nome fantasia + razão social da contraparte Omie (decisão de JX, 2026-12-29).
--
-- A Conciliação exibe o nome fantasia (supplier_name/customer_name, com
-- fallback para a razão social quando não há fantasia — PR #448), mas o
-- extrato bancário frequentemente traz a razão social. Guardar só um dos
-- nomes enfraquecia o casamento e a busca. Esta coluna preserva a razão
-- social ao lado do nome de exibição para o motor e a busca usarem os dois;
-- documento/valor/data continuam sustentando o casamento (nome não é
-- chave única).
--
-- PREPARADA, não aplicada automaticamente: aplicar com autorização de JX
-- antes do sync que popula a coluna (sync full, respeitando cooldown e o
-- ritmo da Omie). O código tolera a ausência da coluna — o upsert do sync
-- remove só counterparty_legal_name e sinaliza, e as leituras caem para o
-- select sem ela — então merge antes da migration não quebra sync nem
-- tela; só não grava/lê a razão social ainda. RLS existente das tabelas
-- cobre a coluna nova (política por linha, sem política nova).

alter table public.payable_titles
  add column if not exists counterparty_legal_name text
    check (counterparty_legal_name is null
      or length(btrim(counterparty_legal_name)) between 1 and 200);

alter table public.receivable_titles
  add column if not exists counterparty_legal_name text
    check (counterparty_legal_name is null
      or length(btrim(counterparty_legal_name)) between 1 and 200);

comment on column public.payable_titles.counterparty_legal_name is
  'Razão social da contraparte (ListarClientes.razao_social). supplier_name exibe o nome fantasia (fallback razão); casamento e busca usam os dois nomes.';
comment on column public.receivable_titles.counterparty_legal_name is
  'Razão social da contraparte (ListarClientes.razao_social). customer_name exibe o nome fantasia (fallback razão); casamento e busca usam os dois nomes.';
