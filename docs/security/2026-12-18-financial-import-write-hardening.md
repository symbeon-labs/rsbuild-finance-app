# Hardening do caminho de importação financeira — 18/12/2026

## Causa
Os Edge Logs do Supabase registraram a carga `clean-load-v2` como chamadas REST diretas via cliente Python (`Python-urllib/3.11`) para `data_sources`, `import_batches` e `financial_records`. As respostas foram HTTP 201. O carregador não chamou `POST /api/imports` nem a RPC `commit_financial_import_trusted`.

A gravação direta deixou 13 lotes em `received`, com 3.420 movimentos efetivamente persistidos e contadores oficiais zerados, sem os eventos de commit esperados.

## Mudança proposta
Migration `20261218010000_restrict_direct_financial_import_writes.sql`:
- revoga INSERT de `service_role` em `financial_records`, `import_batches` e `data_sources`, impedindo que uma chave privilegiada replique a carga direta observada;
- revoga INSERT de `PUBLIC`, `anon` e `authenticated` em `import_batches` e `data_sources`;
- mantém a inserção autenticada de movimentos financeiros sob a policy legada tenant-scoped, que deriva `created_by` de `auth.uid()` e força status `pendente`;
- mantém SELECT e UPDATE privilegiados necessários ao backend;
- preserva a RPC transacional `commit_financial_import_trusted`, executada como função `SECURITY DEFINER` de propriedade de `postgres`.

O endpoint `POST /api/imports` autentica o usuário, verifica membership/capability no tenant, carrega o artefato e chama a RPC trusted. O serviço Python que usou a chave `service_role` não poderá mais inserir diretamente nas três tabelas.

## Validação
O primeiro CI identificou incompatibilidades reais:
- `d02_rls.test.sql` exige que operadores autenticados mantenham INSERT tenant-scoped em `financial_records`;
- `operational_audit_state_transitions.test.sql` fazia seed diretamente como `service_role`;
- a assertion original sobre UPDATE autenticado estava incorreta: a tabela não concede esse privilégio direto.

Ajustes desta revisão:
- preserva a policy de INSERT autenticado em `financial_records`;
- mantém bloqueio de INSERT privilegiado em todas as três tabelas;
- ajusta o teste de auditoria para criar o registro de fixture como owner e validar a atualização/auditoria como `service_role`;
- alinha as assertions ao modelo de privilégios real.

O teste `d02_transactional_imports.test.sql` e `atomic_bank_import_association.test.sql` devem continuar passando para demonstrar que a RPC trusted permanece funcional.

## Limite desta entrega
A migration permanece em revisão e **não foi aplicada ao banco remoto**. Nenhum dado, lote, contador ou credencial foi alterado. A aplicação deve ocorrer após a suíte pgTAP completa passar e após homologação em ambiente isolado, pois QA e produção compartilham o mesmo projeto Supabase.
