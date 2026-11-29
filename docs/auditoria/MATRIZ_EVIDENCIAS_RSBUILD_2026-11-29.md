# Matriz de evidências — Auditoria RSBUILD OS

**Data:** 29/11/2026  
**Repositório:** `symbeon-labs/rsbuild-finance-app`  
**Referência:** branch `main`, snapshot indicado em `docs/README_IMPLEMENTATION_CROSSWALK.md`.

## 1. Escala de evidência

| Código | Significado |
|---|---|
| **CÓDIGO** | Implementação identificada em arquivo versionado. |
| **TESTE-FONTE** | Existe teste automatizado no repositório; não significa que foi executado agora. |
| **CI** | Execução identificada em workflow/run com commit e resultado. |
| **BANCO-REMOTO** | Estrutura, policy ou grant consultado diretamente no projeto Supabase correto. |
| **DEPLOY** | Commit e ambiente implantado identificados. |
| **QA** | Caso funcional executado em ambiente autenticado, com evidência. |
| **OPERAÇÃO** | Aceite do processo pelo responsável operacional. |

Um item só pode receber status **COMPROVADO PONTA A PONTA** quando as evidências exigidas para seu risco estiverem presentes. CÓDIGO e TESTE-FONTE, isoladamente, não comprovam deploy, banco remoto ou operação.

## 2. Matriz de afirmações do relatório versus repositório

| Afirmação | Evidência encontrada | Status atual | Evidência faltante / ação |
|---|---|---|---|
| TypeScript 100% verde | `package.json` possui `typecheck: tsc --noEmit` | **IMPLEMENTADO; EXECUÇÃO ATUAL NÃO VERIFICADA** | Run CI/local no SHA candidato, log e status |
| 219/219 testes aprovados | `npm test` executa testes Node; README registra 162 Node + 199 pgTAP em 25/11 | **NÃO CORROBORADO** | Run de 29/11 ou posterior; separar suites e contagens |
| 68 migrations ativas | Migration de 29/11 existe no repo; documentação D02 lista migrations antigas | **NÃO VERIFICADO NO BANCO** | Inventário de migrations aplicadas no projeto correto + comparação com diretório |
| RLS em todas as tabelas sensíveis | README descreve RLS; D02 registra 15 tabelas com RLS no snapshot de 12/11 | **PARCIAL / DESATUALIZADO** | Consulta atual a `pg_class`, `pg_policies`, grants e tabela por tabela |
| RPC anon totalmente revogada | Migration revoga 4 assinaturas e apenas emite NOTICE para outras funções | **AFIRMAÇÃO EXCESSIVA** | Auditoria global de grants e default privileges com gate fail-closed |
| RBAC Viewer/Operator/Admin/Director | Código usa `owner/admin/operator/viewer`; sem papel `director` | **DIVERGÊNCIA DOCUMENTAL** | Decisão institucional de mapeamento e atualização dos textos |
| Somente Diretoria/Holding aprova divergência e baixa | `canApproveDiscrepantMatch` e `canApproveBatchSettlement` permitem `owner/admin` | **CÓDIGO COMPROVADO; SEMÂNTICA A VALIDAR** | Definir alçadas formais e testar autorização em rotas/endpoints |
| Operador pode fazer match manual, não divergente | `canPerformManualMatch` permite operator; aprova divergência exige owner/admin | **CÓDIGO COMPROVADO** | Cobrir endpoints e tentativas diretas, não apenas UI |
| Torre de Sprints é Holding-only | `canAccessSprintZone` exige owner + slug `rsbuild`; teste nega admin | **CÓDIGO COMPROVADO; REGRA A VALIDAR** | Confirmar se admin da Holding deveria ter acesso |
| Matching por valor, documento, data e direção | `matchTitlesWithRecords` contém documento/nosso número, cliente+valor, valor+data e aproximação; seleção de direção por categoria | **PARCIALMENTE COMPROVADO** | Formalizar algoritmo real; teste FITID/Tier 1 não identificado no trecho |
| FITID impede duplicidade | `matchedRecordIds` impede reuso por ID durante uma execução | **PARCIAL** | Restrição persistente, concorrência, reprocessamento e dedupe cross-run |
| Omie baixa em lote automatizada | Endpoint gera CSV e declara que não envia ao Omie | **EXPORTAÇÃO MANUAL COMPROVADA** | API direta autenticada e aceite em sandbox Omie, se fizer parte do escopo |
| Payload Omie disponível | `buildOmieReceiptPayload` constrói objeto | **BUILDER COMPROVADO** | Transporte HTTP, autenticação, idempotência e confirmação externa |
| Decisões de conciliação persistidas | Endpoint insere em `reconciliation_decisions` | **CÓDIGO COMPROVADO; SCHEMA A RECONCILIAR** | Migration, constraints, RLS, FK tenant-scoped e consulta posterior |
| Decisão + status + auditoria atômicos | Inserção, updates e auditoria são etapas sequenciais | **NÃO COMPROVADO / RISCO** | RPC transacional ou compensação explícita e testes de falha |
| Segregação multi-tenant rigorosa | Guards e filtros organizacionais no código; workspaces documentados | **PARCIAL** | Teste A→B e B→A, bypass de ID, policies, Storage e rotas |
| Canhotos com cadeia de custódia imutável | README adverte que trilha não significa imutabilidade criptográfica; crosswalk exige homologação | **NÃO COMPROVADO COMO IMUTÁVEL** | Hash verificado, Storage privado, retenção, permissões e fluxo mobile real |
| Torre de Controle com liquidez real segregada | Crosswalk confirma cockpit e agregados; não comprova semântica bancária dos saldos | **PARCIAL / DADOS A VALIDAR** | Fonte, classificação de contas, saldos e aceite da Diretoria |
| Design System 100% token-based | Crosswalk registra adoção parcial de ícones e símbolos/emoji remanescentes | **AFIRMAÇÃO NÃO CORROBORADA** | Varredura automatizada de cores hardcoded e auditoria visual de todas as telas |
| Workspaces sem vazamento de marca | Crosswalk confirma separação conceitual e carregamento por organização | **NÃO COMPROVADO PONTA A PONTA** | QA multi-tenant com dois usuários, URLs diretas e API |
| Ambiente publicado corresponde à main | Crosswalk não comprova todos os ambientes | **NÃO VERIFICADO** | Deployment SHA por Preview/produção e comparação com branch |

## 3. Registro de evidências por arquivo

| ID | Arquivo / artefato | O que demonstra | Limite |
|---|---|---|---|
| E-01 | `package.json` | Scripts e dependências declarados | Não executa testes |
| E-02 | `lib/permissions.ts` | Papéis e predicados de autorização | Não prova cobertura de todas as rotas |
| E-03 | `tests/permissions.test.ts` | Casos unitários RBAC definidos | Não prova execução atual nem segurança end-to-end |
| E-04 | `lib/reconciliation.ts` | Matching, tipos e builders de baixa | Não prova correção universal ou persistência |
| E-05 | `app/api/reconciliation-decisions/route.ts` | Inserção de decisão, update de status e audit event | Não mostra atomicidade entre etapas |
| E-06 | `app/api/omie/settlement-csv/route.ts` | Geração de CSV e audit event | Não envia dados ao Omie |
| E-07 | `supabase/migrations/20261129000000_revoke_anon_rpc_execute.sql` | Revoga EXECUTE em quatro assinaturas | NOTICE não é gate fail-closed |
| E-08 | `docs/README_IMPLEMENTATION_CROSSWALK.md` | Limites documentados entre código e homologação | Fotografia estática; requer atualização por commit |
| E-09 | `docs/qa/FINAL_FINANCE_HOMOLOGATION.md` | Sete casos de QA e critérios de saída | Não contém resultados PASS por si só |
| E-10 | `docs/D02_CAPABILITY_MATRIX.md` | Snapshot histórico D02/Supabase de 12/11 | Deve ser reconciliado com evolução posterior |

## 4. Evidências obrigatórias para fechamento

| Gate | Evidência mínima | Responsável pelo aceite | Estado |
|---|---|---|---|
| G-01 CI | Run no commit candidato: typecheck, testes Node e pgTAP, build | Engenharia | PENDENTE |
| G-02 Banco | Snapshot do projeto correto: migrations, tabelas, RLS, policies, grants, RPCs, Storage | Engenharia/DBA | PENDENTE |
| G-03 Segurança | Testes negativos de RBAC, tenant boundary, RPC anon, service-role e endpoints | Engenharia + revisão independente | PENDENTE |
| G-04 Deploy | SHA e estado do Preview por organização/ambiente | Engenharia/DevOps | PENDENTE |
| G-05 QA funcional | QA-01 a QA-07 PASS com evidências sanitizadas | QA + responsável do ambiente | PENDENTE |
| G-06 Financeiro | Matching, importação, baixa manual Omie e reconciliação dos totais | Controladoria | PENDENTE |
| G-07 Operacional | POP, treinamento e aceite de Mundo do Sabor e Hub Açaí | Lideranças locais | PENDENTE |

## 5. Regra de encerramento

Não usar status “A+”, “blindado”, “100%”, “homologado” ou “pronto para produção” sem apontar o ID da evidência e o commit/ambiente correspondente. Toda evidência deve ter data, responsável, origem, escopo e limite conhecido.

**Resultado inicial desta matriz:** há evidência de implementação em diversos domínios; os gates CI atual, banco remoto atual, segurança adversarial, deploy e homologação operacional permanecem sem comprovação nesta inspeção.

## 6. Atualização com evidência direta do Supabase e GitHub Actions

**Projeto Supabase Finance-app:** `vsgbzgoeiatgjopasnlu`  
**Timestamp observado no banco:** `2026-11-29T23:07:18Z`  
**Consulta:** histórico de migrations, catálogo PostgreSQL, RLS/policies, views, ACLs, Storage e Advisors. Leitura somente; sem alteração remota.

| Afirmação | Evidência remota | Status | Ação |
|---|---|---|---|
| Existem 68 migrations aplicadas | Histórico remoto contém **71** versões | **NÚMERO DIVERGENTE** | Reconciliar com migrations da branch e data de ambiente |
| Histórico corresponde ao dia 29/11 | Banco marca 29/11, mas maior versão é `20261206000002` | **ANOMALIA TEMPORAL** | Congelar DDL e confirmar ambiente/snapshot com responsável |
| Todas as tabelas públicas têm RLS | 61 tabelas `public` observadas; nenhuma sem RLS | **COMPROVADO PARA O SNAPSHOT** | Manter teste automatizado em futuras migrations |
| Todas as tabelas com RLS têm policies | Seis tabelas estão sem policy | **NÃO** | Confirmar que são backend-only e que grants não permitem uso indevido |
| Views respeitam RLS | Quatro views estão com `security_invoker=false` e grants a authenticated | **RISCO CRÍTICO** | Converter para invoker ou restringir grants; revisar consumidores |
| Feedback não expõe Auth | `all_client_feedback` seleciona `auth.users.email` e não filtra tenant | **RISCO CRÍTICO / ADVISOR ERROR** | Remover email ou proteger por autorização explícita; restringir view |
| Nenhuma RPC SECURITY DEFINER é callable por anon | `get_unread_pet_notifications_count` e `grant_suggestion_reward` têm EXECUTE para anon/PUBLIC | **FALSO NO REMOTO** | Revogar grants, validar identidade/tenant e fechar search_path |
| Hardening RPC de 29/11 resolveu o problema | Advisors continuam reportando duas funções anon-executable | **NÃO RESOLVIDO** | Migration corretiva e teste fail-closed |
| Leaked Password Protection ativa | Auth Advisor indica desabilitada | **NÃO** | Habilitar no Auth Settings após validação de política/UX |
| Storage de documentos é privado | `rsbuild-source-artifacts`, `feedback-screenshots`, `rsbuild-data-intake` são privados; branding é público | **PARCIALMENTE COMPROVADO** | Validar acesso real por tenant e bucket; público de branding deve conter apenas assets públicos |
| CI técnico verde | CI e Technical validation em Final Finance QA passaram no SHA documental | **PASS NO SHA INFORMADO** | Reexecutar no SHA final após correções |
| Homologação funcional concluída | Job `Functional homologation record` foi SKIPPED | **NÃO EXECUTADA** | Executar QA-01 a QA-07 com evidências |

### Findings do Supabase Advisors

| Finding | Quantidade / severidade | Interpretação |
|---|---|---|
| Exposed Auth Users (`all_client_feedback`) | 1 / ERROR | View do schema público expõe email de Auth |
| Security Definer Views | 4 / ERROR | Views não aplicam RLS do chamador |
| SECURITY DEFINER callable por anon | 2 / WARN | Grants efetivos ainda permitem RPC anônima |
| RLS sem policy | 6 / INFO | Deny-by-default; validar se backend-only |
| Mutable search_path | 3 / WARN | Fixar search_path e qualificar referências |
| Leaked Password Protection | 1 / WARN | Proteção Auth desabilitada |
| Multiple permissive policies | 13 / WARN | Revisar redundância e custo |
| Duplicate indexes | 2 / WARN | Índices duplicados em financial_records e payable_titles |
| Unindexed foreign keys | 77 / INFO | Revisar índices com workload |
| Unused indexes | 15 / INFO | Não remover sem análise de carga |
| Extension in public | 1 / WARN | Avaliar schema de pg_net |

### Views identificadas

- `all_client_feedback`: inclui `auth.users.email`, feedback e organização; grant a authenticated.
- `feedback_analytics`: agregação por organização/categoria/status, SECURITY DEFINER.
- `user_suggestion_stats`: agregação por usuário/organização e recompensas, SECURITY DEFINER.
- `pet_notification_summary`: contagem por usuário/organização, SECURITY DEFINER.

### Tabelas com RLS e sem policy

`agent_integrations`, `intelligence_assignments`, `intelligence_registry`, `intelligence_connections`, `organization_document_upload_intents`, `organization_erp_credentials`.

A ausência de policy não deve ser “corrigida” com `USING (true)`. Para credenciais e upload intents, preferir acesso server-side com service role guardada e nunca exposta ao cliente.

## 7. Execuções CI

| Workflow | Run ID | Resultado | Limite |
|---|---:|---|---|
| CI | 46321188149 | SUCCESS | npm audit, testes Node, typecheck e build |
| Final Finance QA — Technical validation | 46321188168 | SUCCESS | Job técnico verde |
| Final Finance QA — Functional homologation record | 46321188168 | SKIPPED | Não representa homologação funcional |

Os resultados acima correspondem ao commit documental `896522eaa3b139d9e52b3ff03d1593c832f0cf35`; não devem ser atribuídos automaticamente a outros SHAs ou ao deploy de produção.

## 8. Bloqueios prioritários de segurança

1. **P0 — View de feedback:** revisar `all_client_feedback`, que projeta e-mail de `auth.users` e dados de múltiplos tenants.
2. **P0 — RPC de contagem:** `get_unread_pet_notifications_count` é SECURITY DEFINER, callable por anon e não valida `auth.uid()` contra `p_user_id`.
3. **P0 — Grants de função trigger:** revogar EXECUTE público/anon de `grant_suggestion_reward`.
4. **P1 — Views restantes:** `feedback_analytics`, `user_suggestion_stats`, `pet_notification_summary` precisam respeitar RLS ou ter grants/regras de escopo restritos.
5. **P1 — Cronologia de migrations:** 71 migrations com versões até 06/12 em banco cujo relógio marca 29/11; esclarecer antes de qualquer DDL.
6. **P1 — Auth:** ativar proteção contra senhas vazadas após avaliação do impacto de onboarding.
7. **P1 — Search path:** fixar nas três funções listadas pelos Advisors.

### Confirmação adicional — paridade das migrations mais recentes e prontidão dos tenants QA

- Projeto Supabase está `ACTIVE_HEALTHY`, PostgreSQL `17.11.0.011`, região `us-east-2`; foi listada somente a branch Supabase `main`.
- As 18 migrations com versão a partir de `20261129000000` que aparecem no histórico remoto foram encontradas também como arquivos em `main` no GitHub. Para esse subconjunto, não foi observada divergência de nome/arquivo entre o histórico remoto e a árvore da branch.
- A anomalia temporal permanece: banco e branch registram migrations até 06/12/2026, embora o timestamp de execução da consulta seja 29/11/2026. A paridade dos arquivos não explica a cronologia; confirmar se o snapshot/projeto foi avançado ou se há diferença entre o relógio de referência e a linha do tempo do ambiente.
- Existem organizações ativas `mundo_sabor_qa` e `hub_acai_qa`, cada uma com dois membros admin e um operator; também existem `rsbuild_qa_alpha` e `rsbuild_qa_beta`, cada uma com um membro.
- A tabela `qa_evaluations` está vazia (0 registros; sem última avaliação). Isso não prova que nenhum teste manual tenha ocorrido, mas não há registro formal de avaliação QA nesse repositório de evidência.
- Como os conectores disponíveis não autenticam como os usuários desses tenants, o isolamento A→B/B→A não foi exercitado. A existência dos membros torna o teste viável, não o comprova.


### Correção de classificação — seis tabelas sem policy são backend-only no catálogo atual

Consulta adicional de privilégios efetivos confirmou que as seis tabelas listadas acima não concedem SELECT/INSERT/UPDATE/DELETE a `anon` nem a `authenticated`; `service_role` tem os privilégios necessários. Portanto, a ausência de policies é coerente com um desenho backend-only no snapshot observado, não um vazamento direto via Data API. A validação restante é revisar as rotas server-side e garantir que service_role não seja exposta no browser. O finding do Advisor permanece informativo, não deve ser tratado como falha de isolamento por si só.


## 9. Achado adicional de autorização — match divergente pode contornar a UI

| Afirmação | Evidência de código/schema | Status | Ação |
|---|---|---|---|
| Operador não consegue aprovar match divergente | A UI chama `canApproveDiscrepantMatch`, mas API permite `owner/admin/operator`; payload envia apenas `financialRecordId`, `counterpartLabel` textual e justificativa; backend não consulta ERP nem compara valor/direção | **BYPASS SERVER-SIDE CRÍTICO** | Enviar ERP movement ID, consultar os dois registros por tenant, recalcular diferença em centavos e aplicar alçada no backend |
| Decisão prova correspondência com lançamento ERP | Schema de `reconciliation_decisions` tem FK para `financial_records`, mas não possui FK para `erp_movements` | **NÃO COMPROVADO** | Persistir vínculo tipado e tenant-scoped |
| Decisão + status + auditoria atômicos | Insert da decisão, update de status e audit event ocorrem em etapas separadas | **NÃO ATÔMICO** | RPC/transação com vínculo, status e auditoria em commit único |

**Severidade:** Crítica. A restrição de divergência atual é somente client-side e pode ser contornada por chamada direta ao endpoint. Esse finding bloqueia o aceite do RBAC de conciliação até correção e teste negativo.
