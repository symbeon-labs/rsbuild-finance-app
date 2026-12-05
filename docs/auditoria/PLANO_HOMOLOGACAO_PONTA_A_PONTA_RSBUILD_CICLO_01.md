# Plano de homologação ponta a ponta — RSBUILD OS / Ciclo 01

**Data de emissão:** 29/11/2026  
**Base:** `symbeon-labs/rsbuild-finance-app`  
**Objetivo:** converter achados de código em critérios reproduzíveis de segurança, integridade financeira e aceite operacional para Mundo do Sabor, Hub Açaí e Holding RSBUILD.

## 1. Regras de execução e segurança

1. Executar primeiro em Preview/QA, nunca diretamente em produção.
2. Usar dois tenants e dois usuários de teste independentes; dados sintéticos ou sanitizados.
3. Não expor tokens, cookies, chaves, dados bancários, documentos pessoais ou planilhas brutas em logs/PRs.
4. Não aplicar migrations no Supabase remoto sem revisão, backup/plano de recuperação e autorização explícita.
5. Não executar baixas reais no Omie durante homologação técnica.
6. Registrar sempre commit SHA, URL do ambiente, tenant de teste, ator, horário, resultado esperado/observado e evidência.
7. Resultado válido: **PASS**, **FAIL**, **BLOCKED** ou **NOT RUN**. BLOCKED/NOT RUN não podem ser contabilizados como aprovados.

## 2. Pré-condições

- [ ] Commit candidato identificado e congelado para a rodada.
- [ ] CI concluído no mesmo SHA.
- [ ] Preview correspondente em estado READY e SHA conferido.
- [ ] Tenant A e Tenant B preparados com usuários distintos.
- [ ] Papéis owner, admin, operator e viewer provisionados.
- [ ] Fixtures sintéticas CSV/OFX, títulos AR/AP e comprovantes de teste.
- [ ] Projeto Supabase correto identificado por referência não secreta.
- [ ] Snapshot das migrations, tabelas, policies, grants, RPCs e Storage obtido.
- [ ] Conta Omie de sandbox/homologação disponível, caso o conector direto entre no escopo.

Se faltar tenant duplo ou usuários isolados, todos os testes de isolamento devem ser **BLOCKED**, nunca presumidos aprovados.

## 3. Plano de execução

### Fase A — CI e integridade de build

| ID | Teste | Procedimento | Critério de PASS |
|---|---|---|---|
| CI-01 | Typecheck | Executar `npm run typecheck` | Exit code 0 no SHA registrado |
| CI-02 | Testes Node | Executar `npm test` | Todos os testes concluídos sem falhas; total e suites registrados |
| CI-03 | pgTAP | Executar a suíte SQL em banco de teste isolado | Todas as assertions aprovadas; logs preservados |
| CI-04 | Build | Executar `npm run build` | Build concluído no mesmo SHA |
| CI-05 | Reprodutibilidade | Reexecutar CI após qualquer correção | Novo run verde associado ao novo SHA |

### Fase B — Segurança, RBAC e isolamento

| ID | Teste | Procedimento | Critério de PASS |
|---|---|---|---|
| SEC-01 | Viewer read-only | Tentar POST/PUT/DELETE em endpoints financeiros com viewer | 401/403; nenhuma alteração persistida |
| SEC-02 | Operator — match manual | Executar correspondência manual autorizada | Operação permitida e auditada |
| SEC-03 | Operator — divergência | Tentar aprovar divergência por API direta | 403; nenhum status alterado |
| SEC-04 | Operator — baixa em lote | Tentar endpoint/ação de aprovação restrita | 403; nenhum evento de baixa criado |
| SEC-05 | Owner/admin | Repetir ações autorizadas com papéis adequados | Permitido apenas no tenant autorizado |
| SEC-06 | Tenant A → B | Com usuário A, tentar consultar IDs e endpoints de B | Sem leitura, escrita, metadados ou side-channel de dados de B |
| SEC-07 | Tenant B → A | Repetir no sentido inverso | Mesmo isolamento |
| SEC-08 | URL/context tampering | Alterar organizationId, slug, query, body e headers | Servidor deriva/valida associação; nenhum acesso cruzado |
| SEC-09 | RPC anon | Consultar EXECUTE efetivo de anon em todas as funções públicas e overloads | Nenhum grant não autorizado; CI/migration falha se houver resíduo |
| SEC-10 | Storage | Tentar upload, listagem e download de objetos de outro tenant | Negado; prefixo/metadata não substituem policy |
| SEC-11 | Sprint Zone | Testar owner/admin de rsbuild e demais tenants | Resultado coincide com regra formal aprovada; documentar decisão sobre admin |
| SEC-12 | Segredos | Varredura de histórico/árvore e artefatos CI | Nenhum segredo válido; incidentes tratados por rotação, não apenas remoção do arquivo |

**Nota RBAC:** o código atual libera Sprint Zone somente para `owner + rsbuild`. A liderança deve decidir formalmente se `admin` da Holding também deve acessar antes de alterar testes ou implementação.

### Fase C — Banco, RLS e integridade transacional

| ID | Teste | Procedimento | Critério de PASS |
|---|---|---|---|
| DB-01 | Inventário | Comparar migrations versionadas com histórico remoto | Diferenças classificadas e aprovadas |
| DB-02 | RLS | Inspecionar todas as tabelas públicas sensíveis | RLS habilitado e policies coerentes com tenant/role |
| DB-03 | Grants | Inspecionar grants diretos e default privileges | Menor privilégio; anon sem EXECUTE indevido |
| DB-04 | RPCs | Inspecionar SECURITY DEFINER, search_path, grants e validações internas | Sem escalada de privilégio; tenant/ator validados |
| DB-05 | FKs tenant-scoped | Verificar vínculos de registros relacionados | Impossível vincular registro de outro tenant |
| DB-06 | Atomicidade de decisão | Forçar falha entre insert de decisão, update de status e audit event | Rollback integral ou compensação rastreável; nunca sucesso parcial silencioso |
| DB-07 | Idempotência | Reenviar mesma decisão/importação | Sem duplicação indevida; resposta consistente |
| DB-08 | Concorrência | Duas sessões tentam consumir o mesmo movimento/título | Uma única alocação válida ou conflito explícito |
| DB-09 | Auditoria | Tentar alteração/exclusão de evento e verificar cobertura | Política de retenção e imutabilidade descrita sem promessas não implementadas |

### Fase D — Importação e conciliação financeira

| ID | Teste | Procedimento | Critério de PASS |
|---|---|---|---|
| FIN-01 | CSV sintético | Importar arquivo válido com entradas e saídas | Preview, validações e contagens conferem |
| FIN-02 | OFX sintético | Importar FITIDs únicos | Datas, sinais, saldos e IDs normalizados corretamente |
| FIN-03 | Duplicata | Reimportar o mesmo arquivo e linhas | Duplicatas identificadas sem duplicação persistida |
| FIN-04 | Arquivo inválido | Enviar extensão/conteúdo inconsistente e valores inválidos | Rejeição clara; sem persistência parcial |
| FIN-05 | Valor monetário | Testar 0,01; 1.234,56; negativo; estorno; limites | Conversão para centavos sem perda |
| FIN-06 | Direção | Título a receber × saída; título a pagar × entrada | Nunca sugerir match de direção incompatível |
| FIN-07 | Documento/FITID | Testar documento, nosso número e FITID coincidentes/ambíguos | Regra determinística, prioridade documentada e sem colisão silenciosa |
| FIN-08 | Janela de data | Testar limites da tolerância e datas inválidas | Comportamento consistente e explicado |
| FIN-09 | Match duplicado | Duas obrigações candidatas para a mesma movimentação | Não consumir a mesma movimentação duas vezes |
| FIN-10 | Match aproximado | Juros, multa, desconto e divergência fora da tolerância | Classificação correta; divergência exige alçada |
| FIN-11 | Reversão | Executar unmatch e reprocessar | Histórico preservado e estado consistente |
| FIN-12 | Reload/sessão | Confirmar operação, recarregar e entrar novamente | Estado persistido e recuperado do servidor |

### Fase E — Baixas e Omie

| ID | Teste | Procedimento | Critério de PASS |
|---|---|---|---|
| ERP-01 | CSV de baixa | Gerar CSV com lote sintético | Colunas, delimitador, encoding, valores e totais conferidos |
| ERP-02 | Importação manual | Importar em ambiente Omie de homologação | ERP aceita/rejeita com retorno documentado |
| ERP-03 | Payload builder | Validar formato de datas, valores, conta e identificador | Payload conforme contrato oficial vigente |
| ERP-04 | API direta | Somente se implementada, chamar endpoint de sandbox | Autenticação, resposta, erro e idempotência comprovados |
| ERP-05 | Reprocessamento | Reenviar lote após timeout/erro | Sem baixa duplicada; reconciliação do estado externo |
| ERP-06 | Estorno | Simular cancelamento/estorno no ambiente de teste | Evento original preservado e reversão rastreável |

**Gate:** até ERP-04 passar, descrever a capacidade como exportação CSV assistida/manual, não integração direta com Omie.

### Fase F — Logística, canhotos e evidências

| ID | Teste | Procedimento | Critério de PASS |
|---|---|---|---|
| LOG-01 | Upload | Enviar comprovante sintético em QA | Objeto privado, tenant correto e metadados persistidos |
| LOG-02 | Download | Acessar comprovante com usuário autorizado e não autorizado | Autorizado lê; não autorizado recebe negação |
| LOG-03 | Integridade | Calcular hash no upload e verificar no download | Hash confere e algoritmo/documento são registrados |
| LOG-04 | Estado de entrega | Registrar entregue, devolvido, parcial e sem comprovante | Transições e indicadores coerentes |
| LOG-05 | Risco de protesto | Exercitar títulos com/sem canhoto e devolução | Cálculo reproduzível e rastreável; não substitui parecer jurídico |
| LOG-06 | Mobile | Capturar/upload em viewport móvel real | Fluxo utilizável, sem perda de arquivo ou contexto |

### Fase G — Torre de Controle e UX

| ID | Teste | Procedimento | Critério de PASS |
|---|---|---|---|
| UX-01 | Liquidez | Conferir contas livres, reserva e contas com trava | Classificação validada por Controladoria; totais reconciliados |
| UX-02 | Cockpit | Comparar alertas com dados-fonte | Sem alertas falsos por dados ausentes ou desatualizados |
| UX-03 | Responsividade | Testar desktop, tablet e mobile | Sem corte de ações críticas ou scroll inesperado impeditivo |
| UX-04 | Teclado | Navegar sem mouse por fluxos principais | Foco visível, ordem lógica e ações alcançáveis |
| UX-05 | Leitor de tela | Executar roteiro com leitor de tela | Rótulos, status e diálogos compreensíveis |
| UX-06 | Temas | Verificar Sand e Obsidian Dark | Contraste e estados semânticos adequados |
| UX-07 | Tokens | Varredura de cores hardcoded e estilos inline | Exceções documentadas; nenhum claim de 100% sem cobertura completa |

### Fase H — Aceite operacional

| ID | Operação | Cenário | Critério de PASS |
|---|---|---|---|
| OPS-01 | Mundo do Sabor | Operador executa rotina diária com dados sintéticos e POP | Rotina concluída sem intervenção de engenharia; divergências escaladas |
| OPS-02 | Hub Açaí | Operador executa rotina equivalente no tenant próprio | Sem dados cruzados; rotina concluída |
| OPS-03 | Holding | Diretoria revisa cockpit, liquidez e exceções | Indicadores e alçadas aceitos formalmente |
| OPS-04 | Treinamento | Usuários executam tarefas com material operacional | Conclusão registrada e dúvidas/erros catalogados |
| OPS-05 | POP de baixa | Simular lote, divergência, aprovação e contingência | Responsáveis, alçadas e trilha aprovados |

## 4. Critérios de saída do Ciclo 01

O Ciclo 01 só recebe status **HOMOLOGADO** quando:
- CI-01 a CI-05 PASS no mesmo commit candidato;
- SEC-01 a SEC-12 PASS ou exceções formais aprovadas e com mitigação;
- DB-01 a DB-09 PASS no projeto Supabase correto;
- FIN-01 a FIN-12 PASS;
- ERP-01 a ERP-03 PASS para fluxo manual; ERP-04 a ERP-06 somente se integração direta estiver no escopo;
- LOG, UX e OPS aprovados conforme módulos contratados;
- nenhum defeito P0/P1 aberto;
- responsáveis de Engenharia, Controladoria e operação registrarem aceite.

Um teste não aplicável deve conter justificativa, aprovador e risco residual. Não converter BLOCKED ou NOT RUN em PASS.

## 5. Modelo de registro de rodada

| Campo | Valor |
|---|---|
| Rodada / ID | A preencher |
| Commit SHA | A preencher |
| Preview URL | A preencher |
| Supabase project ref | A preencher (não incluir credenciais) |
| Tenant A / Tenant B | A preencher com identificadores de teste |
| Responsável QA | A preencher |
| Data/hora | A preencher |
| Casos PASS / FAIL / BLOCKED / NOT RUN | A preencher |
| Defeitos P0/P1 | A preencher |
| Evidências sanitizadas | A preencher |
| Parecer Controladoria | A preencher |
| Parecer Mundo do Sabor | A preencher |
| Parecer Hub Açaí | A preencher |
| Decisão de release | A preencher |

## 6. Ordem de execução recomendada

1. Resolver divergências documentais e regras de alçada (A-01).
2. Corrigir/validar consistência transacional e validação do endpoint de decisões (A-04).
3. Fortalecer o gate de grants anon (A-05).
4. Reconciliar migration/schema remoto e documentação D02 (A-07).
5. Executar CI no commit candidato (A-06).
6. Executar segurança e isolamento multi-tenant.
7. Executar fluxos financeiros e Omie manual.
8. Executar logística, UX e aceite operacional.
9. Emitir termo de homologação por tenant e ambiente.

**Este plano não autoriza execução em produção, alteração do banco remoto ou baixa financeira real.**

## 7. Atualização após auditoria remota — bloqueios antes de QA funcional

A consulta direta ao projeto Finance-app em 29/11/2026 confirmou riscos que precisam ser tratados antes de declarar o Ciclo 01 homologado.

### Gate SEC-13 — View de feedback e dados de Auth
- Inspecionar consumers de `all_client_feedback`.
- Remover `auth.users.email` da superfície geral ou restringir a uma rota administrativa com autorização server-side explícita.
- Fazer as views de analytics usarem contexto de segurança do chamador, quando compatível.
- Testar usuário A, usuário B, viewer e platform admin; nenhuma leitura cruzada de organização.
- Critério PASS: dados e identificadores só aparecem para os papéis autorizados e no tenant correto.

### Gate SEC-14 — RPCs SECURITY DEFINER expostas
- Revogar EXECUTE de `PUBLIC` e `anon` de `get_unread_pet_notifications_count(uuid,uuid)` e `grant_suggestion_reward()`.
- Para contagem, validar usuário autenticado e `p_user_id = auth.uid()`; exceção administrativa deve ser explícita e testada.
- A função trigger de recompensa não deve ser callable pela Data API.
- Fixar `search_path` e qualificar referências.
- Critério PASS: consulta anônima recebe negação; usuário autenticado só consulta a própria contagem/escopo autorizado; trigger continua funcionando.

### Gate SEC-15 — Outras views SECURITY DEFINER
Revisar `feedback_analytics`, `user_suggestion_stats` e `pet_notification_summary`. Não basta alterar metadado de view sem conferir RLS das tabelas-base, grants e comportamento dos consumidores.
Critério PASS: testes com duas organizações demonstram ausência de agregação ou inferência de dados alheios.

### Gate DB-10 — Tabelas backend-only
Validar acesso esperado de `agent_integrations`, `intelligence_assignments`, `intelligence_registry`, `intelligence_connections`, `organization_document_upload_intents` e `organization_erp_credentials`.
Critério PASS: cliente anon/authenticated não lê nem grava; rotas server-side autorizadas continuam funcionando; nenhum segredo aparece no browser/log.

### Gate DB-11 — Cronologia e paridade de migrations
O histórico consultado contém 71 migrations e versão máxima `20261206000002`, enquanto o relógio do banco indica 29/11/2026. Antes de qualquer alteração:
1. Confirmar project ref e branch/database conectado.
2. Comparar lista remota com o diretório `supabase/migrations` da branch exata.
3. Verificar pipeline/deploy que aplicou migrations com datas futuras.
4. Obter aceite do responsável pelo ambiente.
5. Registrar divergências e plano de reconciliação.
Critério PASS: ambiente, histórico e branch estão reconciliados. Nenhuma migration deve ser aplicada enquanto isso estiver pendente.

### Gate SEC-16 — Auth password protection
Habilitar leaked password protection nas configurações Auth após verificar fluxo de criação/recuperação de conta.
Critério PASS: configuração ativa e teste de senha comprometida rejeitado sem revelar informação excessiva.

### Gate PERF-01 — Índices e policies
Revisar 77 FKs sem índice, dois pares de índices duplicados, 15 índices não utilizados e 13 grupos de policies permissivas sobrepostas. Não remover nem criar índices em produção apenas para zerar Advisors: justificar por cardinalidade, workload, explain/analyze e janela operacional.

### Estado da rodada
- CI técnico do commit documental: **PASS**.
- Registro de homologação funcional no workflow: **SKIPPED**.
- Auditoria remota de estrutura/RLS/advisors: **EXECUTADA — achados críticos abertos**.
- Alterações no Supabase remoto: **NENHUMA**.
- QA autenticado de dois tenants: **NOT RUN**.

**Regra:** SEC-13, SEC-14 e SEC-15 bloqueiam a promoção das superfícies afetadas até correção e reteste. DB-11 bloqueia qualquer DDL/migration remota até reconciliação da cronologia.

### Resultado adicional — Gate DB-10 (privilégios backend-only)

A consulta de privilégios efetivos confirmou que as seis tabelas backend-only não concedem operações de leitura/escrita a `anon` ou `authenticated`, enquanto `service_role` possui os privilégios necessários. O gate de catálogo está **PASS parcial**. Continua pendente revisar os consumidores server-side, verificar que nenhuma chave service_role é exposta no bundle/browser e executar testes negativos autenticados nas rotas que acessam essas tabelas.


## 8. Gate crítico adicional — autorização de conciliação no servidor

### SEC-17 — Bloqueio de bypass da alçada de divergência
1. Como `operator`, chamar diretamente `POST /api/reconciliation-decisions` com `decisionType=manual_match`, um financialRecordId válido, counterpartLabel arbitrário e justificativa.
2. Repetir com movimento ERP de valor diferente, mas sem enviar um ERP movement ID.
3. Repetir enviando ERP movement ID de outra organização.
4. Repetir como `owner/admin` com match divergente e justificativa válida.
5. Repetir o mesmo movimento ERP em duas decisões concorrentes.

**PASS exige:**
- chamadas de operator sem ERP movement ID são rejeitadas;
- servidor busca banco e ERP por ID e organization_id;
- direção incompatível é rejeitada para todos;
- operador não aprova divergência;
- owner/admin pode aprovar divergência somente com justificativa obrigatória;
- vínculo ERP é persistido por FK tenant-scoped;
- decisão, status, vínculo e auditoria são atômicos;
- repetição/concorrência não duplica vínculo;
- nenhuma falha parcial retorna sucesso.

**Estado observado:** NOT RUN — o endpoint atual não recebe ERP movement ID nem valida divergência no servidor. Este gate bloqueia o aceite da conciliação manual e da alçada RBAC até a correção.
