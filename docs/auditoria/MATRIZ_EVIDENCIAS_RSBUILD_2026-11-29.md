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
