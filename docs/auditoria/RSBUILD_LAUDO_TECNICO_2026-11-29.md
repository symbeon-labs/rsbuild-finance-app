# Laudo técnico de auditoria — RSBUILD OS

**Data de referência:** 29/11/2026  
**Repositório:** `symbeon-labs/rsbuild-finance-app`  
**Branch-base inspecionada:** `main`  
**Snapshot identificado no crosswalk:** `ebf52704751fdc95feae576a1b0e0200bfbaefef`  
**Natureza:** auditoria estática documental e de código-fonte. Não constitui pentest, auditoria independente certificada nem homologação de produção.

## 1. Conclusão executiva

O repositório contém uma base significativa de aplicação multi-organização, autorização server-side, ingestão financeira, matching assistido, decisões de conciliação, geração de CSV de baixa e observabilidade. Entretanto, o relatório executivo que motivou esta auditoria contém afirmações mais amplas do que as evidências verificadas permitem sustentar.

**Parecer:** maturidade de implementação relevante, com homologação ponta a ponta ainda parcialmente não demonstrada. Não classificar o sistema integralmente como “100% homologado”, “blindado” ou “excelência operacional” sem fechar os gates de banco remoto, CI atual, segurança adversarial e QA autenticado por tenant.

## 2. Escopo efetivamente inspecionado

Foram lidos diretamente no repositório:
- `package.json`, `README.md` e `tsconfig.test.json`;
- `lib/permissions.ts` e `tests/permissions.test.ts`;
- `lib/reconciliation.ts`;
- `app/api/omie/settlement-csv/route.ts`;
- `app/api/reconciliation-decisions/route.ts`;
- migration `supabase/migrations/20261129000000_revoke_anon_rpc_execute.sql`;
- `docs/README_IMPLEMENTATION_CROSSWALK.md`;
- `docs/qa/FINAL_FINANCE_HOMOLOGATION.md`;
- `docs/qa/IMPORT_EXPORT_HOMOLOGATION_V1.md`;
- `docs/D02_CAPABILITY_MATRIX.md`;
- `docs/ARQUITETURA_INFRAESTRUTURA_E_DECISOES.md`.

A leitura do GitHub não executa comandos no ambiente, não consulta automaticamente o Supabase remoto nem prova qual commit está implantado em cada ambiente.

## 3. Achados relevantes

### A-01 — Divergência entre RBAC descrito e RBAC implementado
**Severidade: Alta | Estado: Confirmado no código**

`lib/permissions.ts` define os papéis `owner`, `admin`, `operator` e `viewer`. Aprovação de baixa em lote e de conciliação divergente é permitida a `owner/admin`. Isso não corresponde literalmente à formulação do relatório de “Diretoria/Holding” e não existe papel `director` no tipo. Além disso, `canAccessSprintZone` libera somente `owner` com slug `rsbuild`; o teste confirma que `admin` é negado.

**Implicação:** revisar a matriz institucional e alinhar documentação, UX, regras de negócio e testes. Não traduzir automaticamente `owner` como Holding ou `admin` como único perfil de Diretoria sem decisão formal.

### A-02 — A geração de CSV Omie não é integração transacional
**Severidade: Alta | Estado: Confirmado no código**

`app/api/omie/settlement-csv/route.ts` declara expressamente que o endpoint não envia dados ao Omie: gera um CSV para importação manual. A presença de `buildOmieReceiptPayload` em `lib/reconciliation.ts` comprova construção de payload, não chamada autenticada nem aceite pelo ERP.

**Implicação:** classificar como exportação assistida/manual. Integração direta exige credenciais seguras, chamada real, idempotência, tratamento de erros, reconciliação de resposta e homologação com ambiente Omie de teste.

### A-03 — O matching não corresponde integralmente ao algoritmo narrado no relatório
**Severidade: Alta | Estado: Confirmado no código**

`matchTitlesWithRecords` prioriza número de documento/nosso número, correspondência por cliente e valor, valor exato com janela de data e, por fim, aproximação percentual. A direção é selecionada por `title.category === "payable"` (saídas) ou, no caso padrão, entradas. O trecho inspecionado não demonstra uma prioridade FITID como Tier 1 nem o scoring multidimensional formal descrito no relatório.

O conjunto `matchedRecordIds` impede reutilização de uma movimentação dentro de uma execução do algoritmo; não comprova bloqueio concorrente ou unicidade persistente entre execuções.

**Implicação:** atualizar a especificação para refletir o algoritmo real e adicionar testes de colisão, títulos sem categoria, sinais opostos, FITID repetido, concorrência e reexecução.

### A-04 — Decisões de conciliação: persistência parcial e consistência distribuída
**Severidade: Alta | Estado: Parcialmente confirmado; requer validação de schema**

`app/api/reconciliation-decisions/route.ts` insere linhas em `reconciliation_decisions`, atualiza `financial_records.status` em operações subsequentes e registra auditoria depois. As etapas não aparecem encapsuladas em uma transação única. Uma falha na sincronização de status é apenas registrada em log e a rota ainda pode responder sucesso.

A validação `invalid = rows.filter(r => !r.decision_type)` não rejeita tipos desconhecidos: o mapeamento anterior converte valores desconhecidos para `manual_match`. O endpoint também aceita `financialRecordId` como string sem validação estrutural local visível; o escopo organizacional do update é aplicado por `organization_id`, mas o vínculo de inserção e suas garantias dependem do schema/RLS.

**Implicação:** validar enum estritamente, validar UUIDs, confirmar FK tenant-scoped, tornar inserção + atualização + auditoria atômicas por RPC/transação e testar falhas parciais/repetição.

### A-05 — Hardening de RPC anônima é específico, não prova revogação global
**Severidade: Alta | Estado: Confirmado no SQL**

A migration `20261129000000_revoke_anon_rpc_execute.sql` revoga EXECUTE de `anon` em quatro assinaturas nomeadas. O bloco final apenas emite `RAISE NOTICE` para funções públicas que ainda tenham EXECUTE; ele não falha a migration nem revoga automaticamente as permissões remanescentes.

**Implicação:** não declarar revogação universal. Adicionar verificação automatizada que falhe se houver grants não autorizados, cobrindo funções, overloads, default privileges e roles efetivas; validar no banco remoto.

### A-06 — Números de testes do relatório não estão demonstrados pelo snapshot
**Severidade: Média | Estado: Não comprovado**

`package.json` define `npm test` como compilação de `tests/*.test.ts` via `tsconfig.test.json` e execução Node.js. O README registra uma execução histórica de 162 testes Node + 199 verificações pgTAP (361 no total, em 25/11/2026). Isso não confirma 219/219 em 29/11/2026. `npm run typecheck` e `npm test` não foram executados nesta auditoria remota.

**Implicação:** anexar run atual de CI, commit exato, logs e contagens separadas por suíte. Não misturar testes Node, verificações pgTAP e assertions como se fossem a mesma unidade.

### A-07 — Documentação de capacidades contém snapshots e afirmações de datas diferentes
**Severidade: Média | Estado: Confirmado documentalmente**

`docs/D02_CAPABILITY_MATRIX.md` é datado de 12/11/2026 e descreve ausência de entidade persistida de decisões de conciliação; o endpoint atual em main escreve em `reconciliation_decisions`. Isso pode refletir evolução posterior, mas exige reconciliar a migration/schema e atualizar o documento. O próprio README e o crosswalk são mais cautelosos ao distinguir implementação, deploy e homologação.

**Implicação:** manter data, commit e fonte de verdade em cada diagnóstico. Documentos antigos não devem ser usados como fotografia atual sem revisão.

### A-08 — QA ponta a ponta já tem protocolo, mas não evidência de execução
**Severidade: Alta | Estado: Pendente de evidência externa**

`docs/qa/FINAL_FINANCE_HOMOLOGATION.md` define sete casos, exige dois tenants de teste, dados sintéticos e evidências; bloqueia quando faltam usuários/organizações. O documento afirma que Preview READY não equivale a homologação. Não foram apresentados nesta inspeção resultados PASS assinados para os sete casos.

**Implicação:** executar o protocolo e registrar commit, URL do Preview, usuários de teste identificados sem PII, resultados e evidências sanitizadas.

## 4. Avaliação por domínio

| Domínio | Parecer de código | Gate ainda necessário |
|---|---|---|
| TypeScript e testes | Scripts e configuração existem; números atuais não executados | CI atual no commit candidato |
| RBAC | Regras centrais implementadas e testes unitários presentes | Testes negativos server-side em cada rota crítica |
| Multi-tenant | Workspaces e guards documentados; updates observados com escopo de organização | Testes adversariais entre dois tenants e auditoria das policies |
| RLS | Migrations versionadas e hardening específico presente | Catálogo remoto, grants, policies e testes pgTAP atuais |
| Importação financeira | Parser/persistência documentados e cobertos por plano de QA | Importação sintética autenticada, dedupe, reload e falhas |
| Matching | Algoritmo determinístico com prevenção de reuso em memória por execução | Validar regras, colisões e idempotência persistente |
| Baixa Omie | CSV assistido e payload builder | Não há prova de integração direta; homologar importação manual |
| Decisões de conciliação | Endpoint persiste decisões e sincroniza status em etapas | Atomicidade, validação estrita, FK tenant-scoped e falhas |
| Torre de Controle | Componentes e APIs documentados no crosswalk | Conferência de dados, latência e ambiente publicado |
| UI/UX | Sistema de ícones e temas documentados; adoção parcial registrada | Testes de teclado, leitor de tela e viewports reais |

## 5. Parecer final

O RSBUILD OS apresenta uma arquitetura em evolução consistente e mecanismos reais de governança. A evidência disponível, porém, não sustenta uma declaração global de “100% homologado” ou “blindado”. O status recomendado para o encerramento do Ciclo 01 é:

**IMPLEMENTADO EM PARTE / PRONTO PARA HOMOLOGAÇÃO CONTROLADA — com gates de segurança, consistência transacional e QA operacional ainda abertos.**

A liberação de cada capacidade deve ser individualizada por organização e ambiente, conforme o modelo de maturidade já estabelecido no README.

## 6. Referências de código

- [RBAC](../../lib/permissions.ts)
- [Testes RBAC](../../tests/permissions.test.ts)
- [Motor de conciliação](../../lib/reconciliation.ts)
- [Endpoint de decisões](../../app/api/reconciliation-decisions/route.ts)
- [Exportação de baixa Omie](../../app/api/omie/settlement-csv/route.ts)
- [Hardening de RPC](../../supabase/migrations/20261129000000_revoke_anon_rpc_execute.sql)
- [Crosswalk README × implementação](../README_IMPLEMENTATION_CROSSWALK.md)
- [Plano de homologação financeira](../qa/FINAL_FINANCE_HOMOLOGATION.md)

## 7. Atualização — auditoria direta do Supabase remoto

**Projeto consultado:** Finance-app, ref `vsgbzgoeiatgjopasnlu`  
**Timestamp do banco:** `2026-11-29 23:07:18 UTC`  
**Método:** leitura do histórico de migrations, catálogo PostgreSQL, policies, grants, views, buckets e Supabase Advisors. Nenhum DDL, DML ou migration foi executado nesta rodada.

### A-09 — Views SECURITY DEFINER expostas e possível vazamento entre organizações
**Severidade: Crítica | Estado: Confirmado no banco remoto**

O catálogo identificou quatro views em `public` sem `security_invoker=true`, todas com ACL que concede acesso a `authenticated`:
- `all_client_feedback`;
- `feedback_analytics`;
- `user_suggestion_stats`;
- `pet_notification_summary`.

A definição de `all_client_feedback` faz JOIN direto em `auth.users` e projeta `u.email AS user_email`, além de listar feedbacks sem filtro explícito de tenant. O advisor classifica o caso como **Exposed Auth Users / ERROR**. As outras três views também operam como SECURITY DEFINER e podem agregar dados fora do escopo do usuário se as policies das tabelas-base não forem aplicadas.

**Ação imediata recomendada:** suspender a exposição de `all_client_feedback` a usuários comuns até revisão do contrato consumidor; remover o e-mail da view ou substituir por dado de perfil explicitamente autorizado; converter as views compatíveis para `security_invoker=true` (PostgreSQL 15+) e testar cada consumer com dois tenants. Não alterar a view em produção sem verificar consumidores e regressões.

### A-10 — RPCs SECURITY DEFINER executáveis por anon
**Severidade: Crítica | Estado: Confirmado no banco remoto**

O catálogo confirmou EXECUTE herdado de `PUBLIC` e grants explícitos para `anon` em:
- `public.get_unread_pet_notifications_count(uuid, uuid)`;
- `public.grant_suggestion_reward()`.

A função `get_unread_pet_notifications_count` aceita `p_organization_id` e `p_user_id`, executa como SECURITY DEFINER e sua definição não valida `auth.uid()`, membership nem igualdade entre o usuário solicitado e o usuário autenticado. Isso permite consulta arbitrária de contagens de notificações de outros usuários/organizações por quem consiga invocar a RPC.

`grant_suggestion_reward` é função trigger, mas permanece com EXECUTE público/anon por ACL padrão. Uma função trigger não deve ser exposta como RPC de aplicação.

**Ação imediata recomendada:** revogar EXECUTE de `PUBLIC` e `anon` nas duas assinaturas; manter apenas grants mínimos necessários. Para a função de contagem, exigir usuário autenticado, validar `p_user_id = auth.uid()` (ou regra administrativa formal) e validar membership do tenant; definir `search_path` seguro e qualificar objetos. A função trigger deve permanecer invocável pelo trigger sem ser callable diretamente pela API. Confirmar grants efetivos depois da correção.

### A-11 — Seis tabelas com RLS habilitado, mas sem policy
**Severidade: Média/Alta | Estado: Confirmado no banco remoto**

As tabelas são:
- `agent_integrations`;
- `intelligence_assignments`;
- `intelligence_registry`;
- `intelligence_connections`;
- `organization_document_upload_intents`;
- `organization_erp_credentials`.

RLS está habilitado e nenhuma policy foi encontrada. Isso normalmente resulta em negação para `anon/authenticated`, não em acesso irrestrito; pode ser intencional para tabelas manipuladas exclusivamente por backend/service role. Contudo, é necessário conferir o modelo de acesso e os consumidores server-side, especialmente credenciais ERP e upload intents. Não criar policies genéricas para “resolver” o advisor.

### A-12 — Histórico remoto de migrations excede a data do banco
**Severidade: Alta | Estado: Anomalia confirmada; causa não determinada**

O banco informa timestamp `2026-11-29 23:07 UTC`, mas registra **71 migrations** com maior versão `20261206000002` (06/12/2026). Há 18 versões a partir de 29/11, incluindo 14 versões posteriores a 29/11. A listagem inclui recursos de dezembro (ERP export configs, controlled agent integrations, intelligence registry e Data Intake).

Isso pode indicar relógio/snapshot de ambiente, branch/database adiantado, aplicação de migrations datadas no futuro ou divergência entre ambiente e referência temporal do projeto. A auditoria não assume qual hipótese é verdadeira.

**Ação obrigatória:** congelar qualquer tentativa de aplicar migrations pendentes; comparar a lista remota com `supabase/migrations` da branch alvo, conferir projeto/branch/ref e histórico de deploy, e obter confirmação do responsável pelo ambiente antes de qualquer alteração. Não tratar “71 migrations ativas” como quantidade homogênea de funcionalidades homologadas.

### A-13 — Hardening de 29/11 não revogou todo EXECUTE de anon
**Severidade: Crítica | Estado: Confirmado no banco remoto**

Apesar da migration `20261129000000_revoke_anon_rpc_execute`, o advisor e o catálogo ainda mostram as duas funções SECURITY DEFINER acima executáveis por `anon`. O bloco `RAISE NOTICE` da migration não falha quando encontra permissões remanescentes e não faz revogação global.

**Conclusão:** a migration atual não atende ao objetivo declarado de eliminar EXECUTE anônimo nas RPCs públicas. É necessário um inventário completo por assinatura, role e herança de PUBLIC, seguido de correção explícita e teste fail-closed.

### A-14 — Advisories adicionais de segurança e desempenho
**Severidade: Média | Estado: Confirmado no Supabase Advisors**

- Leaked Password Protection está desabilitada no Supabase Auth.
- Três funções têm `search_path` mutável: `grant_suggestion_reward`, `get_unread_pet_notifications_count` e `update_erp_export_configs_updated_at`.
- Há 13 grupos de policies permissivas sobrepostas; revisar semântica e custo, sem presumir vulnerabilidade apenas pela contagem.
- Há dois pares de índices duplicados: `financial_records_dedupe_idx` / `financial_records_org_dedup_key_uidx`, e `payable_titles_org_dedup_key_uidx` / `payable_titles_org_dedup_uidx`.
- O advisor reporta 77 FKs sem índice de cobertura.
- Há 15 índices não utilizados; não removê-los sem análise de workload e janela de observação.
- A extensão `pg_net` está instalada em `public`; avaliar migração de schema com documentação e impacto.
- As tabelas `public` observadas (61) estão todas com RLS habilitado. Seis não têm policies; a ausência de policy é deny-by-default para clientes, mas precisa ser compatível com os serviços esperados.

### A-15 — CI técnico executado; homologação funcional não executada
**Severidade: Alta | Estado: Confirmado no GitHub Actions**

Para o commit documental `896522eaa3b139d9e52b3ff03d1593c832f0cf35`:
- workflow **CI**: sucesso; npm audit, testes Node, TypeScript e build concluídos;
- workflow **Final Finance QA**: validação técnica concluída com sucesso;
- job **Functional homologation record**: **SKIPPED**.

Portanto, o CI técnico deste commit está verde. Isso não significa que os sete casos de homologação financeira tenham passado. O gate funcional continua aberto.

## 8. Decisão de segurança após a consulta remota

**Bloqueio recomendado para promoção a produção:** resolver ou mitigar A-09, A-10 e A-13 antes de expor as superfícies afetadas. A-12 exige reconciliação de ambiente e migrations antes de qualquer DDL. A-11 deve ser validado por arquitetura de acesso, não corrigido com policies amplas.

Nenhuma migration, policy, grant, view, função, tabela, dado ou configuração foi alterado no Supabase remoto durante esta auditoria.

### Complemento de A-12 — paridade e estado do ambiente

O projeto está `ACTIVE_HEALTHY`, PostgreSQL `17.11.0.011`, região `us-east-2`, com uma branch Supabase listada (`main`). As 18 migrations com versão a partir de `20261129000000` do histórico remoto foram localizadas também como arquivos na branch GitHub `main`. Portanto, a evidência atual aponta paridade de nomes/arquivos para esse subconjunto, não um descompasso de migration ausente. A cronologia continua anômala em relação ao relógio do banco; a causa não foi determinada e precisa de confirmação do responsável pelo ambiente.

### Complemento de A-08 — prontidão QA sem evidência de execução

Há tenants ativos `mundo_sabor_qa` e `hub_acai_qa`, com membros de perfis admin/operator disponíveis. Existem também `rsbuild_qa_alpha` e `rsbuild_qa_beta`. A tabela `qa_evaluations` contém zero registros. Isso não descarta testes manuais fora do registry, mas não há registro formal de avaliação nessa tabela. A inspeção atual não autenticou como usuários QA e não executou os testes de isolamento entre tenants.


### Correção de A-11 — ausência de policy em seis tabelas é compatível com backend-only

Consulta de privilégios efetivos confirmou que as seis tabelas não concedem SELECT/INSERT/UPDATE/DELETE a `anon` nem a `authenticated`; `service_role` possui os privilégios necessários. A ausência de policies, portanto, parece intencional e resulta em negação para clientes. Classificar A-11 como **Informativo / backend-only confirmado no catálogo**, mantendo a revisão de rotas server-side e da não exposição de service_role como validação residual. Não criar policies adicionais apenas para remover o aviso do Advisor.


## 9. Achado adicional — bypass server-side da alçada de conciliação divergente

### A-16 — A restrição de divergência existe apenas na interface
**Severidade: Crítica | Estado: Confirmado por cruzamento UI + API + schema remoto**

A interface `app/components/finance/conciliacao-view.tsx` verifica `canApproveDiscrepantMatch(role)` antes de efetuar um match manual. Entretanto, o cliente chama `onReconciliationDecision(recordId, "manual_match", omieRecord.description, justification)`, enviando somente o ID da movimentação bancária, um rótulo textual e a justificativa.

A rota `app/api/reconciliation-decisions/route.ts` autoriza `owner/admin/operator`, aceita `manual_match`, não recebe um identificador de `erp_movements`, não consulta o valor/direção do lançamento ERP e não recalcula divergência no servidor. Em seguida, registra a decisão e atualiza o status da movimentação financeira para `conciliado`.

O schema remoto confirma que `reconciliation_decisions` possui FK tenant-scoped para `financial_records`, mas não armazena um vínculo tipado com `erp_movements`. A tabela `erp_movements` possui identificador, organização, valor em centavos e direção, além de policy de leitura para membros da organização.

**Impacto:** um operador pode contornar a trava visual e chamar a API diretamente para registrar `manual_match` com qualquer `counterpartLabel`, inclusive em cenário divergente ou sem correspondência ERP validada. O servidor não tem dados suficientes para distinguir match exato de divergente. A regra de alçada não está efetivamente garantida no backend.

**Correção necessária:**
1. A UI deve enviar o ID do movimento ERP, nunca apenas sua descrição.
2. O backend deve buscar ambos os registros por `id + organization_id` e recalcular direção e diferença em centavos.
3. Operador só pode confirmar correspondência dentro da tolerância formal; divergência exige owner/admin e justificativa.
4. Persistir FK tenant-scoped para o movimento ERP e decisão auditável.
5. Fazer a gravação da decisão, vínculo, atualização de status e evento de auditoria em uma única transação/RPC.
6. Rejeitar enum desconhecido, UUID inválido, movimento de outro tenant, vínculo duplicado e reprocessamento não idempotente.
7. Testar chamada direta de API como operator com valor divergente e sem ERP ID; ambas devem falhar sem efeitos colaterais.

**Bloqueio:** até a correção, a aprovação de divergências não deve ser considerada protegida por RBAC server-side. Não liberar a capacidade de conciliação manual em produção com base apenas na trava da UI.
