# Auditoria arquitetural — Conciliação → Finanças → Governança

**Escopo:** código principal, contratos HTTP, schema Supabase remoto, migrations e estado operacional do Mundo do Sabor QA.  
**Data:** 2026-12-18  
**Issue:** #254  
**Estado:** auditoria concluída; implementação funcional condicionada à aprovação do contrato e correção das lacunas P0.

## 1. Resumo executivo

A base já contém os blocos necessários para a arquitetura proposta: importação idempotente, registros financeiros por organização, decisões de conciliação, títulos a pagar/receber, baixas, classificações DRE e eventos de classificação. O problema principal é de fronteira de domínio e elegibilidade: a fila de revisão está embutida na tela de DRE, o DRE ainda apresenta KPIs de caixa calculados sobre todos os movimentos válidos, e não existe uma etapa persistida e inequívoca de fechamento/handoff entre a operação de conciliação e a consolidação financeira.

**Não foi aplicada migration nem escrita no banco remoto durante esta auditoria.** A inspeção foi somente leitura.

## 2. Mapa de código confirmado

| Área | Arquivo | Evidência / responsabilidade atual |
|---|---|---|
| Entrada e seleção de workspace | `app/page.tsx` | Autenticação Supabase, membership e seleção de organização |
| Navegação | `app/components/shell/sidebar.tsx` | Finanças, Reconciliação, Logística e Governança são módulos irmãos |
| Contratos de navegação | `app/types/workspace.ts` | `ModuleType` contém os quatro módulos; `NavSection` separa as telas |
| Workspace operacional | `app/workspaces/operational-workspace.tsx` | Monta importações, conciliação, baixas, DRE e Torre no mesmo workspace |
| Estado operacional | `app/workspaces/operational/use-operational-workspace.ts` | Carrega `/api/imports`, records e estados de operação |
| Motor de conciliação | `app/components/finance/conciliacao-view.tsx` e `app/components/finance/conciliacao/use-conciliacao.ts` | Correspondência banco/Omie, divergências e decisões |
| Motor DRE | `lib/dre-engine.ts` | Classifica movimentos em `suggested`, `review`, `excluded` e `overridden`; rateio fixo só existe para rubricas documentadas |
| Tela DRE | `app/components/finance/relatorios-dre-view.tsx` | Busca classificações persistidas e hospeda a fila de revisão com aprovação manual |
| API de classificação | `app/api/dre-classifications/route.ts` | GET lista classificações; POST grava override via RPC e auditoria |
| Torre | `app/components/executive/torre-controle-view.tsx` | Abas estratégia, fluxo, controladoria, sincronização e DRE |
| DRE executivo | `app/components/executive/torre-controle/tab-dre.tsx` | Visão DRE separada que deve ser somente leitura e agregada |

## 3. Schema remoto observado

Projeto Supabase `rsbuild-finance-app` (Postgres 17.11), consultado em modo read-only.

Tabelas relevantes existentes:

- `organizations`, `organization_memberships`
- `financial_accounts`, `data_sources`, `import_batches`, `source_artifacts`, `financial_records`
- `erp_snapshots`, `erp_movements`
- `receivable_titles`, `payable_titles`, `payable_payment_allocations`, `settlements`
- `reconciliation_decisions`
- `dre_classifications`, `dre_classification_events`
- `audit_events`

Campos importantes confirmados:

- `financial_records`: organização, conta, origem, lote de importação, data, descrição, valor em centavos, moeda, direção, categoria, status, chave de deduplicação e payload bruto.
- `import_batches`: status tipado (`received`, `parsed`, `validated`, `rejected`, `committed`), hash, contagens, usuário e timestamps.
- `reconciliation_decisions`: organização, movimento financeiro, tipo de decisão, contraparte, justificativa, ator e data.
- `dre_classifications`: rubrica, tratamento, confiança, status, origem da classificação, versão de regra, rateios, revisor e timestamps.
- `dre_classification_events`: ator, tipo de evento, estado anterior/novo e justificativa.

As tabelas críticas observadas têm RLS habilitado. As políticas consultadas restringem leitura por membership da organização. Escrita de classificação DRE é centralizada na RPC `save_dre_classification`; escrita direta foi revogada na migration de hardening. A RPC precisa continuar sendo revisada com atenção porque a migration atual usa `SECURITY DEFINER`; não criar novos caminhos privilegiados para resolver permissões.

## 4. Migrations e views existentes

A migration remota inclui, entre outras:

- `d02_transactional_imports`: importação transacional, hash do arquivo, idempotência e artefato de origem.
- `dre_classification_persistence`, `dre_classification_write_policies`, `harden_dre_classification_writes`, `validate_dre_allocations`: persistência e histórico de classificação.
- `create_dre_cash_reporting_views_v1`: views `dre_cash_movements_v1` e `dre_cash_daily_summary_v1`, ambas com `security_invoker = true`.
- `financial_title_ingestion`, `transactional_bank_title_allocations_v1`, `reconciliation_reversal`: títulos, alocações, baixa e estorno.
- `title_source_times`: precisão temporal de origem.

A view `dre_cash_movements_v1` remove snapshots de saldo diário e saldo inicial, mas não é um contrato de fechamento. Ela expõe os movimentos de caixa da origem e não filtra a elegibilidade por aprovação operacional. Deve ser tratada como fonte preliminar, não como ledger fechado.

## 5. Lacunas P0 identificadas

### P0.1 — Fila no domínio errado
A fila de revisão está dentro de `RelatoriosDreView`. O componente calcula os itens `review`, apresenta os formulários de rubrica/unidade/justificativa e chama `POST /api/dre-classifications`. A tela financeira está, portanto, executando trabalho de preparação que deve pertencer à Conciliação.

### P0.2 — KPIs de caixa não representam a consolidação elegível
Na tela DRE, `totals`, `categories` e `months` são calculados a partir de `rows` (movimentos válidos filtrados apenas por ano e por snapshots de saldo). Esses KPIs incluem registros sem classificação aprovada. Em outra seção, `dreEngine.pnl` é calculado a partir das classificações com alocação. O mesmo relatório mistura, assim, totais brutos de caixa com uma prévia classificada. Separar explicitamente:
- caixa bruto importado (indicador preliminar);
- classificação sugerida;
- revisão pendente;
- classificação validada;
- consolidação fechada.

### P0.3 — Ausência de estado de handoff/fechamento
O schema atual registra importação, decisão de conciliação e classificação DRE, mas não oferece um estado de lote/competência que represente fechamento operacional aprovado e entregue ao domínio financeiro. Não inferir fechamento a partir de `financial_records.status` ou do simples fato de existir uma classificação.

### P0.4 — A fila não é um recurso independente
A fila depende do motor DRE executado no cliente e do conjunto de records carregado no workspace. A API GET de classificações é limitada a 1.000 registros e exige capability `finance`; a extração deve definir paginação, escopo por competência e acesso de operador ao módulo Reconciliação sem abrir permissões financeiras adicionais.

### P0.5 — Estados atuais não distinguem claramente sugestão e aprovação
O motor gera `suggested` para algumas regras automáticas, `review` para casos sem segurança/rateio, `excluded` para transferências/estornos e `overridden` para classificação manual. A interface rotula a ação manual como “Aprovar classificação”, mas o banco grava `overridden`. O contrato novo precisa definir o significado de cada estado e a diferença entre revisão humana, aprovação, fechamento e baixa.

## 6. Estado real do Mundo do Sabor QA observado

Consulta somente leitura ao tenant `mundo_sabor_qa`:

| Indicador | Resultado |
|---|---:|
| Registros financeiros | 4.087 |
| Registros com status `pendente` | 4.087 |
| Classificações DRE persistidas | 0 |
| Decisões de conciliação | 0 |
| Lotes de importação | 14 |
| Lotes `committed` | 1 |
| Registros declarados no lote committed | 667 |
| Lotes `received` | 13 |
| Registros declarados nos lotes received | 0 |
| Registros efetivamente vinculados aos lotes received | 3.420 |

**Achado adicional de integridade P0:** consulta por lote confirmou que os 13 lotes em `received`, cada um com `record_count = 0` e `accepted_count = 0`, já possuem 3.420 registros efetivamente vinculados em `financial_records`. Os outros 667 registros pertencem ao único lote `committed`. Portanto, os metadados do lote divergem do conteúdo persistido e o estado `received` não pode ser interpretado como ausência de ingestão. Não corrigir contagens nem promover status automaticamente: primeiro rastrear a origem da gravação e preservar os dados. O estado atual não permite homologar a passagem Conciliação → Finanças.

Para comparação, o tenant de produção `mundo_sabor` foi observado com 667 registros financeiros, zero classificações DRE, zero decisões de conciliação e um lote de importação. Nenhum dado foi alterado.

## 7. Contrato de domínio proposto

### Conciliação é proprietária de
- Importação, integridade, deduplicação e proveniência.
- Correspondência entre extrato, ERP, títulos e liquidações.
- Revisão de classificações gerenciais pendentes.
- Registro de divergências, justificativas e evidências.
- Aprovação operacional e fechamento por organização/competência.

### Finanças é proprietária de
- Leitura de dados elegíveis para consolidação.
- Ledger/visão financeira consolidada, DRE e indicadores.
- Status explícito de preliminar versus fechado.
- Reconciliação de totais de origem, totais aprovados e itens excluídos.

### Governança é proprietária de
- Síntese read-only de todos os domínios.
- Indicadores de completude, riscos, pendências e exceções.
- Drill-down para o domínio operacional responsável.
- Visão por organização e holding conforme autorização.

### Estados sugeridos para o ciclo
`received → parsed → validated → matched / needs_review → reviewed → approved → closed → consolidated`

Estados terminais e exceções:
- `rejected`: lote inválido ou não aceito.
- `excluded`: movimento identificado como fora do escopo financeiro, com justificativa.
- `reopened`: fechamento reaberto por ator autorizado, com evento e motivo.
- `reversed`: operação de baixa/alocação estornada, sem apagar histórico.

O contrato deve ser implementado por lote/competência e item, sem substituir os estados legados de `financial_records`, `settlements` ou `dre_classifications` até concluir a migração compatível.

## 8. Sequência de implementação e gates

1. **Auditoria — concluída:** mapa de componentes, APIs, tabelas, migrations, RLS e estado QA documentado.
2. **Contrato de handoff — especificado nesta entrega:** falta validar nomes finais dos estados, critério de fechamento e papéis de aprovação com a operação.
3. **Fila de revisão — pendente:** extrair interface/consulta para Conciliação, preservando RPC, eventos e histórico.
4. **Finanças elegível — pendente:** separar bruto/preliminar de classificado/aprovado/fechado e impedir dupla contagem.
5. **Torre — pendente:** consolidar sinais de todos os módulos sem permitir mutação de origem.
6. **Navegação/permissões — pendente:** mover a fila para Reconciliação e manter DRE em Finanças; revisar capability checks server-side.
7. **QA — bloqueado até os gates anteriores:** executar casos de importação, duplicidade, divergência, rateio, aprovação, fechamento, reabertura, estorno e isolamento multi-tenant.

## 9. Critérios para iniciar migrations

Nenhuma migration de produção deve ser aplicada até:
- modelo de fechamento e transições serem aprovados;
- invariantes de idempotência e append-only serem cobertas por testes;
- políticas RLS e autorização server-side serem validadas;
- estratégia de compatibilidade e backfill ser definida;
- execução no ambiente Mundo do Sabor QA passar pelos testes de regressão.

## 10. Fontes de implementação

- `app/components/finance/relatorios-dre-view.tsx`
- `app/api/dre-classifications/route.ts`
- `lib/dre-engine.ts`
- `app/components/finance/conciliacao-view.tsx`
- `app/components/shell/sidebar.tsx`
- `app/workspaces/operational-workspace.tsx`
- Migrations listadas na seção 4.


## 11. Investigação de causa — divergência dos lotes clean-load-v2 (18/12/2026)

Nova verificação somente leitura do tenant `mundo_sabor_qa` confirmou a distribuição:

| Versão / status | Lotes | Contagem declarada | Contagem real em financial_records | inserted_count no metadata |
|---|---:|---:|---:|---:|
| `clean-load-v2` / `received` | 13 | 0 | 3.420 | 3.420 |
| `d02` / `committed` | 1 | 667 | 667 | 667 |

Os 13 lotes `clean-load-v2` foram criados entre 12:40:23 e 12:44:17 UTC. Em cada lote, `financial_records.created_at` começa poucos segundos após `received_at`; todos os registros estão vinculados ao respectivo `import_batch_id`. Os metadados guardam `inserted_count`, `rejected_count` e `duplicate_count`, mas as colunas oficiais do lote ficaram zeradas e o status permaneceu `received`.

### Rastreamento do caminho oficial

O código de `POST /api/imports` na branch `main`:
1. valida e normaliza o arquivo;
2. grava o artefato em `rsbuild-source-artifacts`;
3. chama `commit_financial_import_trusted`;
4. a função SQL delega a `private.commit_financial_import_trusted`, que insere registros e, na mesma transação, atualiza o lote para `committed`, preenche `record_count`/`accepted_count`/`rejected_count` e grava `financial_import_committed`;
5. a API registra `import.committed`.

A função SQL oficial `private.commit_financial_import` segue o mesmo princípio transacional: inserção dos registros, atualização do lote e evento de auditoria na mesma transação.

### Conclusão técnica

**Causa imediata confirmada:** os 13 lotes foram persistidos por um caminho de ingestão diferente do contrato transacional oficial `d02`/ `commit_financial_import_trusted`, ou por uma execução que contornou a atualização final e a auditoria desse contrato. Evidências: `metadata.version = clean-load-v2`, `status = received`, contadores oficiais zerados, `metadata.inserted_count` coerente com os registros efetivos e ausência, para cada lote, dos eventos `financial_import_committed` e `import.committed` associados.

**Limite da investigação:** o código atual do repositório não contém uma implementação identificável de `clean-load-v2`; a pesquisa na árvore `main` encontrou o caminho oficial `/api/imports` e as funções SQL `d02`, mas não o executor que gerou os 13 lotes. Portanto, ainda não é possível atribuir o desvio a um script, usuário ou serviço específico. É necessário obter o artefato/commit do carregador externo (Antigravity ou outro executor) e seus logs de execução para fechar a atribuição causal.

### Integridade e segurança

- Nenhuma linha, status, contador ou arquivo foi alterado nesta investigação.
- Não executar backfill nem promover os lotes para `committed` com base apenas em `metadata.inserted_count`.
- Os 3.420 registros continuam em `pendente`; não há evidência de decisões de conciliação ou classificação DRE para eles.
- Tratar os lotes como ingestão persistida, porém não certificada pelo fechamento transacional oficial.
- Antes de nova carga, bloquear/restringir o carregador alternativo e exigir que toda ingestão passe pela RPC transacional oficial, com validação pós-commit de lote, contadores, artefato e eventos de auditoria.


### 11.1. Evidência definitiva nos Edge Logs — executor identificado por tecnologia

A consulta aos Edge Logs do Supabase para 18/12/2026, entre 12:39:00 e 12:46:00 UTC, fechou a lacuna sobre o mecanismo de gravação:

- As chamadas que criaram os lotes e inseriram movimentos aparecem como requisições REST diretas ao PostgREST: `POST /rest/v1/import_batches`, `POST /rest/v1/financial_records` e `POST /rest/v1/data_sources`.
- O User-Agent registrado é `Python-urllib/3.11`, não o runtime Node da aplicação.
- As respostas foram HTTP 201 para a criação dos lotes e dos registros.
- As chamadas ocorreram em sequência por arquivo, com criação do lote seguida de uma ou mais inserções em `financial_records`.
- Os logs registram uso de uma chave Supabase da família secreta no gateway; o valor da chave não foi recuperado nem reproduzido neste relatório.

Isso confirma que a carga `clean-load-v2` foi feita por um carregador Python externo, usando a Data API diretamente para inserir `import_batches` e `financial_records`, contornando o endpoint `POST /api/imports` e a RPC transacional `commit_financial_import_trusted`. O nome comercial/origem exata do executor (Antigravity ou outro processo) e o responsável humano ainda não podem ser provados apenas pelo User-Agent e IP dos logs.

**Risco operacional:** o caminho direto permitiu persistir os movimentos sem o fechamento transacional, sem atualizar contadores/status e sem gerar os eventos de auditoria esperados. A chave secreta foi usada em um cliente Python; é necessário confirmar onde ela estava armazenada, quem tinha acesso e se foi temporária. Se a chave foi distribuída fora de um ambiente backend controlado, rotacioná-la e revisar os logs de uso. Não expor nem copiar a chave em scripts, issues ou documentação.

**Correção estrutural requerida:** impedir que carregadores externos gravem diretamente em `financial_records` e `import_batches`; encaminhar a carga pelo backend autenticado e pela RPC oficial. Antes de qualquer backfill, identificar e preservar o manifesto original de arquivos e o script Python que executou essa carga.
