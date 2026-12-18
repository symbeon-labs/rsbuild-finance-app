# Hardening do caminho de importação financeira — 18/12/2026

## Causa
Os Edge Logs do Supabase registraram a carga `clean-load-v2` como chamadas REST diretas via cliente Python (`Python-urllib/3.11`) para `data_sources`, `import_batches` e `financial_records`. As respostas foram HTTP 201. O carregador não chamou `POST /api/imports` nem a RPC `commit_financial_import_trusted`.

A gravação direta deixou 13 lotes em `received`, com 3.420 movimentos efetivamente persistidos e contadores oficiais zerados, sem os eventos de commit esperados.

## Mudança proposta
Migration `20261218010000_restrict_direct_financial_import_writes.sql`:
- revoga INSERT de `PUBLIC`, `anon`, `authenticated` e `service_role` em `financial_records`, `import_batches` e `data_sources`;
- remove as policies legadas que autorizavam operadores a inserir diretamente nessas tabelas;
- mantém leitura por membros;
- mantém UPDATE de `financial_records` para a rota de decisões de conciliação;
- mantém os privilégios de leitura/manutenção necessários ao backend;
- preserva a RPC transacional `commit_financial_import_trusted`, executada como função `SECURITY DEFINER` de propriedade de `postgres`, que é o único caminho de criação de registros/lotes/fontes.

O endpoint `POST /api/imports` já autentica o usuário, verifica a membership/capability no tenant, carrega o artefato e chama a RPC trusted. Portanto, não é necessário mudar o fluxo funcional da interface.

## Testes
Foi adicionado `supabase/tests/restrict_direct_financial_import_writes.test.sql` com 12 assertions pgTAP para:
- bloquear INSERT direto para browser roles e service_role;
- remover policies de INSERT legadas;
- garantir execução exclusiva da RPC pelo service_role;
- garantir que a RPC continua SECURITY DEFINER e propriedade de postgres;
- preservar SELECT e UPDATE usados pela conciliação e pelo backend.

O teste existente `d02_transactional_imports.test.sql` e `atomic_bank_import_association.test.sql` também devem ser executados na suíte para confirmar que a função transacional continua operante após a revogação de INSERT direto.

## Limite desta entrega
A migration está preparada para revisão, mas **não foi aplicada ao banco remoto**. Nenhum dado, lote, contador, chave ou credencial foi alterado. A aplicação deve ocorrer primeiro em ambiente QA, seguida de verificação de privilégios, teste da importação pelo endpoint oficial e tentativa negativa de INSERT direto com credenciais de backend.
