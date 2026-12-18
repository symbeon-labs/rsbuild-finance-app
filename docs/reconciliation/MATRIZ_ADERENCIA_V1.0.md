# MATRIZ DE ADERÊNCIA — CONTRATO DE CONCILIAÇÃO RSBUILD V1.0

**Repositório:** `symbeon-labs/rsbuild-finance-app`  
**Baseline auditada:** `main` consultada em 18/12/2026; branches/PRs abertas identificadas separadamente.  
**Referência normativa:** `docs/reconciliation/CONTRATO_CONCILIACAO_RSBUILD_V1.0.md`  
**Status geral:** ADERÊNCIA PARCIAL — não homologado ponta a ponta.

## 1. Legenda e regra de evidência

- **IMPLEMENTADO:** há evidência no código integrado ao `main` e/ou migration integrada, cobrindo o requisito descrito.
- **PARCIAL:** existe componente, fluxo limitado, implementação em PR não integrada, ou falta comprovação operacional/integração.
- **FALTANTE:** não foi localizada implementação suficiente para o requisito.
- **NÃO COMPROVADO:** não confundir ausência de evidência consultada com prova de inexistência; requer teste/inspeção adicional.

A classificação é por requisito e não por nome de módulo. CI verde comprova checks automatizados daquele SHA; não comprova homologação funcional real, migration remota, UI autenticada ou operação no Mundo do Sabor QA.

## 2. Resumo executivo

| Domínio | Implementado | Parcial | Faltante / não comprovado | Diagnóstico |
|---|---:|---:|---:|---|
| Dados e persistência | 5 | 4 | 3 | Base financeira e alocações existem; estado canônico unificado não |
| APIs e regras | 4 | 5 | 4 | Escritas transacionais de alocação/estorno existem; endpoint de decisões tem correção pendente |
| Motor de correspondência | 3 | 3 | 3 | Motores especializados existem; orquestração integrada ainda não |
| Interface | 3 | 3 | 3 | Mesa e fila existem; alçadas e estados não estão plenamente refletidos |
| Testes e homologação | 3 | 3 | 5 | Unitários/pgTAP existem; E2E financeiro real e homologação incompletos |
| Integrações e consolidação | 2 | 2 | 4 | OFX/CSV e exportações parciais; API Omie e camada diretiva precisam de validação |

**Conclusão:** há uma fundação operacional significativa, não um contrato já implementado. Os maiores bloqueios são a consistência entre decisão e alocação, a alçada de divergência, a integração do URO ao pipeline real e a homologação ponta a ponta.

## 3. Matriz detalhada

### A. Dados e banco de dados

| ID | Requisito V1.0 | Evidência localizada | Status | Lacuna / ação necessária |
|---|---|---|---|---|
| DB-01 | Ledger de movimentos bancários | `financial_records` com organização, data, valor em centavos, direção e status; migrations e testes operacionais referenciam esses campos | IMPLEMENTADO | Verificar constraints/RLS/grants finais no schema remoto e mapear aliases de status |
| DB-02 | Títulos a receber e pagar | `receivable_titles`, `payable_titles`, campos de saldo e status | IMPLEMENTADO | Documentar mapeamento de status entre legados e títulos canônicos |
| DB-03 | Alocações bancárias | `settlements` e `payable_payment_allocations`, com `financial_record_id`, valores e idempotency key | IMPLEMENTADO | Conferir constraints de unicidade e invariantes dos dois lados em schema atual |
| DB-04 | Baixa manual com origem explícita | PR #228 introduziu `settlement_origin` e fluxo manual; corpo da PR informa migration aplicada remotamente | IMPLEMENTADO | Confirmar estado remoto e consistência com rotas legadas |
| DB-05 | Reversão auditável | PR #229 introduziu campos de reversão e RPC; PR #244 corrige justificativa em contas a pagar | IMPLEMENTADO | Executar testes funcionais AR/AP, inclusive exportada e repetição |
| DB-06 | Histórico de decisões | `reconciliation_decisions` e eventos auditáveis; teste `operational_audit_state_transitions` | IMPLEMENTADO | Decisão não possui vínculo tipado suficiente com movimento ERP/candidato no desenho atual descrito em #206 |
| DB-07 | Correspondência com FK para ambos os lados | #206 registra que a decisão não persiste FK para `erp_movements`; API recebe apenas financialRecordId e rótulo textual | FALTANTE | Criar vínculo tipado/tenant-scoped entre movimento, documento ERP e decisão |
| DB-08 | Estado unificado de ciclo de vida | Banco usa estados próprios como `pendente`, `conciliado`, `parcial`, `baixado`, `open`, `partially_paid`, `paid`, `estornada` e `reversed` | PARCIAL | Criar mapeamento normativo dos estados-alvo V1.0 para cada entidade; não introduzir status genérico em tabela errada |
| DB-09 | Ledger de auditoria | `audit_events`, eventos de atualização e decisão; testes estruturais/operacionais | IMPLEMENTADO | Verificar atomicidade e consistência do evento por caminho de escrita |
| DB-10 | Constraints de integridade e isolamento | RPCs com filtro `organization_id`, locks e policies tenant-scoped descritas nas PRs #228/#229/#231 | PARCIAL | Fazer auditoria integral de RLS, FK compostas, constraints e privilégios no schema realmente implantado |
| DB-11 | Idempotência de importação e alocação | Hash/dedup em importação; `idempotency_key` nas alocações e RPCs | IMPLEMENTADO | Cobrir todos os caminhos legados e importações reprocessadas |
| DB-12 | Modelo canônico de identidade externa | #252 exige resolução explícita de identidade entre banco, Omie e título; ainda em Shadow Mode | PARCIAL | Implementar e persistir o mapeamento canônico com provenance e unicidade tenant-scoped |

### B. APIs e regras de negócio

| ID | Requisito V1.0 | Evidência localizada | Status | Lacuna / ação necessária |
|---|---|---|---|---|
| API-01 | Sugestão read-only de movimento ↔ título | `GET /api/reconciliation/bank-suggestions` documentado na spec existente; PR #232 restringe critérios | IMPLEMENTADO | Validar paginação, performance e evidências retornadas com volume real |
| API-02 | Confirmação transacional de alocação bancária | PR #231 move lógica para `private.confirm_bank_title_allocation`, service-role trusted boundary, actor verificado, locks e validação de direção/saldo | IMPLEMENTADO | Homologar AR/AP no QA; confirmar estado remoto e erros de concorrência |
| API-03 | Baixa manual transacional | `POST /api/reconciliation/manual-settlements` e `confirm_manual_settlement`, PR #228 | IMPLEMENTADO | Remover/delegar rota legada `POST /api/settlements` para impedir caminho paralelo |
| API-04 | Estorno transacional | `POST /api/reconciliation/allocations/reverse`, RPC e correção de justificativa PR #244 | IMPLEMENTADO | Testes funcionais por tipo, estado exportado e idempotência |
| API-05 | Decisão e atualização de status atômicas | Em `main`, `POST /api/reconciliation-decisions` insere decisão, tenta atualizar status separadamente e continua mesmo se update falhar; auditoria também é chamada depois | PARCIAL / BLOQUEADOR | PR #256 contém RPC `apply_reconciliation_decisions_trusted` e rota que usa admin client, mas PR está aberta/draft. Não está integrado ao main. Além disso, a RPC atual ainda marca movimento como conciliado por `manual_match`/`erp_match` sem exigir alocação financeira ativa |
| API-06 | Alçada de divergência validada no servidor | PR #206 registra que UI verifica `canApproveDiscrepantMatch`, mas endpoint aceita owner/admin/operator e não recalcula diferença/direção | FALTANTE / P0 | Incluir ERP movement ID, recalcular diferenças no backend, persistir FK e exigir owner/admin em divergência |
| API-07 | `unmatch` coerente com alocações | Spec anterior documenta que `unmatch` pode rebaixar status sem reverter alocação ativa | FALTANTE / P0 | Bloquear unmatch com alocação ativa ou exigir reversão transacional; estado deve derivar das alocações |
| API-08 | Importação com commit transacional e proveniência | `commit_financial_import_trusted`, fluxo oficial e migrations de importação; PR #256 também endurece writes diretos | PARCIAL | PR #256 ainda aberta/draft; não aplicar migrations remotas antes de validação/homologação isolada |
| API-09 | Limites de payload e validação | Rota da PR #256 valida array 1–500, tipos, UUIDs e comprimentos; não integrada ao main | PARCIAL | Integrar após revisão funcional; incluir vínculo ERP e invariantes de alocação |
| API-10 | Idempotência e concorrência em decisões | RPC #256 usa locks de financial_records em ordem estável; não possui idempotency key explícita para decisão | PARCIAL | Definir chave/idempotência e comportamento de retry; impedir duas decisões contraditórias em lote |
| API-11 | Exportação/retorno ERP rastreável | Há status `exportada` e proteções de estorno após exportação | PARCIAL | Mapear ciclo de exportação, confirmação de retorno e reconciliação de divergência ERP |
| API-12 | Auditoria atômica | RPC #256 tenta gravar decisão, status e audit na mesma transação; main atual grava em etapas separadas | PARCIAL | Integrar RPC validada; garantir que gatilhos/eventos não dupliquem ou contradigam auditoria |

### C. Motor de correspondência e orquestração

| ID | Requisito V1.0 | Evidência localizada | Status | Lacuna / ação necessária |
|---|---|---|---|---|
| ENG-01 | Correspondência título ↔ movimento | `lib/reconciliation.ts`; PR #232 exige evidência documental ou de contraparte, valor e janela temporal | IMPLEMENTADO | Unificar sem duplicar regras entre matcher bancário e matcher de títulos |
| ENG-02 | Reconciliação de títulos importados | `lib/title-reconciliation.ts` com exact/divergent/probable/ambiguous/new/duplicate_in_file e rota `POST /api/titles/reconcile`, PR #177 | IMPLEMENTADO | Testar todos os layouts e garantir que resultado continue read-only até confirmação |
| ENG-03 | Correspondência bidirecional | PR #105 e motores atuais tratam entradas/saídas e títulos AR/AP | PARCIAL | Verificar cobertura consistente de todas as fontes e transferências internas |
| ENG-04 | Estados AGREEMENT/CONFLICT/AMBIGUOUS etc. | PR #252 implementa núcleo determinístico URO e adaptadores tipados em Shadow Mode | PARCIAL | PR #252 é draft; integrar pipeline de dados e executar shadow run comparativo |
| ENG-05 | Orquestração única dos motores | #252 informa que adaptadores são funções puras e ainda não existe pipeline que carregue dados reais, resolva identidade e execute lote completo | FALTANTE | Criar executor de lote, adaptadores de produção, identidade canônica e observabilidade |
| ENG-06 | Decisão automática nunca liquida em Shadow Mode | PR #252 retorna `settlementAuthorized: false` e não escreve no ledger | IMPLEMENTADO (no escopo Shadow) | Preservar essa trava até política e homologação explícitas |
| ENG-07 | Transferências internas | Detector e UI possuem aba/indicadores de transferências | PARCIAL | Validar pareamento bilateral, mesmo valor, contas distintas e ausência de geração de receita/despesa |
| ENG-08 | Pagamentos parciais e agrupados | RPC de alocação aceita múltiplos movimentos para título; settlement suporta alocações; #252 preserva um título ↔ vários movimentos | IMPLEMENTADO | Testar também uma movimentação distribuída em múltiplos títulos e invariantes cruzadas |
| ENG-09 | Confiança/evidências explicáveis | Matchers retornam notas/evidências e #252 define evidence set | PARCIAL | Padronizar evidências, score e explicação para UI/API/auditoria sem expor heurística opaca |

### D. Interface e experiência operacional

| ID | Requisito V1.0 | Evidência localizada | Status | Lacuna / ação necessária |
|---|---|---|---|---|
| UI-01 | Mesa de Conciliação | `conciliacao-view.tsx`, tabs, KPIs, filtros, comparação Banco ↔ Omie e action dock; PRs #154/#156 | IMPLEMENTADO | Ajustar textos para distinguir sugestão, decisão e liquidação |
| UI-02 | Fila de revisão/lote | `useConciliacao`, `UnmatchedTab`; PR #180 e #242 corrigem navegação/progresso | IMPLEMENTADO | Confirmar fila de exceções de fato, com prioridade, responsável, SLA e histórico completo |
| UI-03 | Evidência e explicação da sugestão | PR #233 expõe explicação de match à Rubi; matcher tem notes/evidence | PARCIAL | Exibir evidências tipadas, origem, score, diferenças e razão da alçada na mesa |
| UI-04 | Separação visual sugestão/confirmado/liquidado | UI possui KPIs de conciliado, pendente e sugestões; contrato exige distinção semântica | PARCIAL | Não usar badge “conciliado” como sinônimo de título liquidado; mostrar estado da alocação |
| UI-05 | Alçada de divergência na UI | UI possui `canApproveDiscrepantMatch` conforme #206 | PARCIAL | UI não é fronteira de segurança; backend precisa aplicar a mesma alçada |
| UI-06 | Revisão com justificativa e trilha | Action dock e justificativas rápidas; decisões persistidas | PARCIAL | Garantir justificativa obrigatória conforme tipo/risco e histórico consultável |
| UI-07 | Hierarquia Conciliação → Financeiro → Governança | Mesa está dentro de Financeiro na UI atual; a arquitetura proposta coloca Conciliação como camada anterior | FALTANTE | Refatorar navegação/ownership de domínio sem duplicar a operação financeira |
| UI-08 | Fila de revisão dentro da Conciliação | UI possui pendentes e lote dentro da Mesa; não comprovado workflow completo de revisão de exceções | PARCIAL | Consolidar revisão como subfluxo explícito da Conciliação |
| UI-09 | DRE e Torre de Controle como síntese | Há KPIs e Torre de Controle com CTAs para Conciliação; hierarquia e agregações do contrato não comprovadas | PARCIAL | Auditar origem dos indicadores, filtros por status e consistência com ledger/alocações |

### E. Testes e homologação

| ID | Requisito V1.0 | Evidência localizada | Status | Lacuna / ação necessária |
|---|---|---|---|---|
| QA-01 | Testes unitários de correspondência | Testes de `lib/reconciliation`, title matcher e PR #232/#242 | IMPLEMENTADO | Consolidar cobertura de bordas e regressão com fixtures versionadas |
| QA-02 | Testes pgTAP de alocação e estorno | PRs #228/#229/#231/#244 incluem testes estruturais e guardas | IMPLEMENTADO | Confirmar que cada teste roda na pipeline atual e em banco limpo |
| QA-03 | Testes de segurança do endpoint de decisões | #256 inclui teste estrutural da RPC; PR #206 registra bypass em main | PARCIAL | Testar bypass HTTP real por papel, divergência, tenant e alocação; merge da correção não basta |
| QA-04 | Teste de atomicidade da decisão | Teste #256 verifica existência/owner/grants da RPC, não prova todos os efeitos/rollback de cenários de negócio | PARCIAL | Acrescentar pgTAP de sucesso e rollback para decisão + status + audit, incluindo registros inexistentes, tenant cruzado e payload contraditório |
| QA-05 | Teste parcial/agrupado ponta a ponta | Regras e RPCs existem; evidência funcional QA pendente nas PRs | PARCIAL | Rodar casos AR/AP e um movimento → vários títulos |
| QA-06 | Teste de reversão ponta a ponta | Estrutura e RPC existem; PR #229 deixou cenários funcionais pendentes | PARCIAL | Testar reversão AR/AP, manual/bancária, exportada e repetição |
| QA-07 | E2E autenticado Mundo do Sabor QA | PR #246 prepara smoke read-only login/workspace; ainda requer secrets e execução | PARCIAL | Executar smoke; depois criar E2E financeiro controlado separado |
| QA-08 | Shadow run URO com dados QA | PR #252 lista como pendente e relata lote de novembro indisponível nesta sessão | FALTANTE | Disponibilizar dataset autorizado, rodar shadow e comparar contra decisões humanas |
| QA-09 | Homologação visual/operacional | PR #222 registrou checks automatizados, mas homologação autenticada dos fluxos permaneceu pendente | FALTANTE | Homologar OFX → preview → decisão → alocação → Financeiro em organização QA |
| QA-10 | Homologação por organização e isolamento | Testes tenant-scoped e sandbox existem; prova operacional completa com dois tenants não localizada | PARCIAL | Teste real com duas organizações QA e usuário com papéis distintos |
| QA-11 | CI no SHA da PR #256 | No head `3b979c505fafe7de7530067be5d281c8a9e06c9a`, workflows CI, Full Verification, Database Tests, Final Finance QA, Sandbox Access e PWA reportaram success | IMPLEMENTADO (CI desse SHA) | PR continua draft e não integrada; sucesso de CI não é homologação nem aplicação de migration |
| QA-12 | Critérios CA-01 a CA-20 cobertos integralmente | Há cobertura parcial distribuída por PRs e testes | FALTANTE | Criar matriz de rastreabilidade requisito → teste → evidência → ambiente → responsável |

### F. Integrações e consolidação

| ID | Requisito V1.0 | Evidência localizada | Status | Lacuna / ação necessária |
|---|---|---|---|---|
| INT-01 | Importação OFX | Parsers e fluxo bancário; PR #223 corrige decimal Bradesco e FITID multi-conta | IMPLEMENTADO | Homologar amostras e saldos por conta |
| INT-02 | Importação CSV/planilhas ERP | Mapeador e parsers Omie/ERP; UI importa CSV de movimentos e títulos | IMPLEMENTADO | Importação manual não é integração API; preservar proveniência por linha |
| INT-03 | Integração Omie via API | UI principal informa que, na V1 atual, CSV exportado é importado manualmente e API fica fora desse fluxo | FALTANTE | Implementar sincronização autenticada, cursor/escopo, identidade canônica, retries e reconciliação de retorno |
| INT-04 | Exportação de baixas e retorno ERP | Estados `exportada` e proteção de reversão após exportação | PARCIAL | Homologar exportação e confirmação remota, com idempotência e compensação |
| INT-05 | Consolidação Financeiro | Baixas atualizam saldos de títulos; indicadores e DRE existem no produto | PARCIAL | Provar que todos os relatórios consomem exclusivamente dados conciliados/alocados e não sugestões |
| INT-06 | Governança/Torre de Controle | Torre tem visão/CTAs e KPIs de conciliação | PARCIAL | Integrar indicadores de exceção, exposição e qualidade com origem e timestamp |
| INT-07 | Hierarquia de domínio da V1.0 | UI atual apresenta Conciliação dentro do contexto Financeiro | FALTANTE | Reorganizar domínio e ownership conforme arquitetura contratada |
| INT-08 | Logs e observabilidade das integrações | Eventos de auditoria e logs estruturados em alguns fluxos | PARCIAL | Unificar correlation ID, source batch, external ID, tentativas, falhas e reprocessamento |

## 4. Achados críticos e decisões necessárias

### P0 — Não liberar confirmação enquanto houver bypass de alçada

**Evidência:** PR #206 documenta A-16: UI verifica `canApproveDiscrepantMatch`, mas `POST /api/reconciliation-decisions` aceita owner/admin/operator, não recebe ID do movimento ERP, não recalcula diferença/direção e pode marcar o movimento como conciliado com base em rótulo textual.

**Ação:** bloquear o caminho de divergência no backend; exigir movimento ERP tipado; recalcular evidências/diferença no servidor; exigir owner/admin para divergência; persistir decisão e vínculo; testar tentativa direta por operador.

### P0 — Não confundir decisão com liquidação

**Evidência:** a rota de `main` insere `reconciliation_decisions`, tenta atualizar `financial_records.status` em operação separada e continua mesmo em erro; auditoria também ocorre depois. A migration/rota proposta em PR #256 faz a escrita de decisão/status/auditoria atomicamente, mas ainda define status `conciliado` para `manual_match` e `erp_match` sem exigir alocação ativa.

**Ação:** tornar status conciliado derivado de alocação ativa integral ou de classificação explicitamente distinta; decisão humana não substitui alocação. Revisar semântica de `unmatch` e impedir estado contraditório.

### P1 — URO existe em Shadow Mode, não como orquestrador de produção

**Evidência:** PR #252 implementa núcleo determinístico e adaptadores puros, sem pipeline que carregue os dados reais, resolva identidade canônica e execute lote completo. PR está draft; testes e shadow run ainda marcados como pendentes.

**Ação:** concluir revisão, CI e shadow run no QA. Manter `settlementAuthorized: false` até homologação e política explícita.

### P1 — Há mais de um caminho de escrita para baixa

**Evidência:** PR #228 registra que `POST /api/settlements` legado foi mantido sem alteração; baixa manual canônica tem endpoint próprio.

**Ação:** auditar consumidores da rota legada, deprecar ou delegar ao fluxo canônico sem quebrar PRs/integrações. Garantir que nenhum caminho atualize título sem alocação e auditoria.

### P1 — Omie por API não está no fluxo da Mesa

**Evidência:** texto da interface informa importação manual de CSV de movimentos e que integração por API fica fora do fluxo atual.

**Ação:** tratar integração Omie API como etapa separada de integração, com identidade canônica, escopo tenant, logs e reconciliação de retorno.

## 5. Estado das PRs relacionadas

| PR | Estado observado | Relação com o contrato | Decisão |
|---|---|---|---|
| #177 | Merged | Reconciliação de títulos antes da persistência | Base implementada |
| #228 | Merged | Baixa manual canônica | Base implementada; rota legada pendente |
| #229 | Merged | Estorno transacional | Base implementada; homologação funcional pendente |
| #231 | Merged | Trusted boundary da alocação bancária | Base implementada; homologação AR/AP pendente |
| #232 | Merged | Regras de matching e alçada de baixa na UI | Base implementada; não fecha A-16 |
| #242 | Merged | Fila e progresso da conciliação em lote | Base implementada |
| #244 | Merged | Justificativa de estorno AP | Base implementada |
| #206 | Open / Draft | Documenta bypass de alçada A-16 | Bloqueador a resolver |
| #246 | Open | Smoke E2E read-only Mundo do Sabor QA | Executar após secrets; não valida financeiro |
| #252 | Open / Draft | URO Shadow Mode | Não integrar como autoridade financeira ainda |
| #256 | Open / Draft | Hardening de importação + RPC atômica de decisões | CI verde no head consultado; revisar semântica, concluir review e integrar antes de aplicar migration |

## 6. Ordem de execução recomendada

1. **P0 — Decisões:** fechar A-16; corrigir separação decisão/alocação; definir comportamento de `unmatch`; atualizar endpoint e schema com vínculo tipado ao movimento ERP.
2. **P0 — Caminho de escrita:** revisar PR #256; testar atomicidade real; garantir que status não seja promovido a conciliado sem alocação ativa.
3. **P1 — Baixas:** auditar e fechar rota legada `POST /api/settlements`; validar parcial, agrupada, manual e bancária.
4. **P1 — URO:** concluir PR #252 e executar shadow run com dataset QA autorizado; comparar com decisão humana; não autorizar settlement.
5. **P1 — Homologação:** executar smoke #246 e depois E2E financeiro autenticado por organização, incluindo isolamento e papéis.
6. **P2 — Integrações:** Omie API, exportação/retorno e observabilidade ponta a ponta.
7. **P2 — Arquitetura de produto:** mover ownership/navegação da Conciliação para a camada contratada e alinhar Financeiro/DRE/Governança.

## 7. Critério para declarar aderência

Não declarar “aderente” ou “homologado” até que:
- todos os requisitos P0 estejam IMPLEMENTADOS e testados;
- CA-01 a CA-20 tenham teste associado e evidência rastreável;
- as migrations estejam aplicadas em ambiente isolado de QA, nunca diretamente no banco compartilhado sem plano aprovado;
- os fluxos autenticados sejam executados com evidência;
- os resultados sejam reconciliados com dados de origem;
- Financeiro e Governança demonstrem que não consolidam sugestões/pendências como liquidações.

**Resultado desta auditoria:** baseline V1.0 congelada; aderência parcial; operação financeira ponta a ponta ainda não homologada.


## 8. Atualização de execução — 18/12/2026 (revalidação)

### Baseline documental
- PR #257 foi revalidada pelo GitHub como mergeable e incorporada por squash ao `main`.
- Commit de merge: `d513be481c60e02b9d1122d40e43535dcf529b10`.
- Contrato V1.0 e matriz passam a estar disponíveis no branch principal.

### Verificação direta do Mundo do Sabor QA
Consulta somente leitura ao projeto Supabase `vsgbzgoeiatgjopasnlu`, organização `mundo_sabor_qa` (`550e8400-e29b-41d4-a716-446655440002`):

| Entidade | Registros encontrados |
|---|---:|
| `financial_records` | 4.087 |
| `receivable_titles` | 552 |
| `payable_titles` | 977 |
| `erp_movements` | 0 |
| `reconciliation_decisions` | 0 |
| `settlements` | 0 |
| `payable_payment_allocations` | 0 |

**Interpretação:** há base suficiente de movimentos bancários e títulos para preparar testes de correspondência bancária↔título, mas não há movimentos ERP persistidos nem decisões/alocações para validar o ciclo completo. A homologação banco↔Omie e comparação URO contra decisões humanas fica bloqueada até carregar/importar o dataset ERP autorizado e executar as revisões humanas de referência. Nenhum dado foi alterado por esta consulta.

### PR #256 — revalidação do SHA
No SHA `3b979c505fafe7de7530067be5d281c8a9e06c9a`, os seis workflows consultados terminaram com `success`: Full Verification, Database Tests, PWA Build Verification, CI, Sandbox Access Verification e Final Finance QA. O check Vercel também estava `success`.

Isso valida os checks automatizados do commit, mas **não autoriza merge**: a RPC ainda promove decisão `manual_match`/`erp_match` a `financial_records.status='conciliado'` sem alocação ativa; não exige nem persiste `erpMovementId`; não recalcula direção/diferença no banco; e não bloqueia `unmatch` com alocação ativa. Foi registrado comentário de revisão bloqueante na PR #256. A PR permanece aberta/draft e suas migrations não constam na lista de migrations aplicadas ao projeto remoto.

### Estado da sequência solicitada

| Etapa | Situação em 18/12/2026 | Gate para avançar |
|---|---|---|
| 1. Integridade das decisões / PR #256 | EM CORREÇÃO — CI verde, sem aprovação semântica | Remover promoção de status por decisão; introduzir prova ERP tipada; bloquear unmatch com alocação ativa; testar rollback |
| 2. Alçadas / A-16 | IDENTIFICADO, NÃO RESOLVIDO | Backend recalcula valor/direção, exige owner/admin em divergência e persiste vínculo ERP |
| 3. Unificar operações | PARCIAL | Consolidar escrita de alocação, baixa manual, decisão e estorno; retirar/delegar rota legada; auditoria atômica por operação |
| 4. URO | SHADOW MODE | Conectar adaptadores ao carregamento real e identidade canônica; manter `settlementAuthorized=false` |
| 5. Mundo do Sabor QA | BLOQUEADO PARA HOMOLOGAÇÃO COMPLETA | Importar movimentos ERP; preparar amostra de referência; executar testes autenticados AR/AP e comparar decisões |
| 6. Financeiro e Governança | AGUARDANDO HOMOLOGAÇÃO | Ajustar consolidação e hierarquia somente após os gates anteriores |

### Ações de governança registradas
- Comentário técnico bloqueante adicionado à PR #256 com os requisitos de correção.
- A-16 reafirmado na PR #206 como achado de auditoria, não como correção implementada.
- Comentário adicionado à PR #252 mantendo URO em Shadow Mode e exigindo shadow run auditável no QA.

**Conclusão atualizada:** a baseline V1.0 foi incorporada ao `main`. A execução técnica começou, mas as etapas 1–6 ainda não estão concluídas. Não aplicar migrations ao Supabase compartilhado nem liberar conciliação financeira operacional enquanto os P0 e a homologação permanecerem pendentes.
