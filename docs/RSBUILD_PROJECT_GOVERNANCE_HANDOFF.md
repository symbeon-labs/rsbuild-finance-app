# Handoff — Camada RSBUILD de Desenvolvimento e Governança de Projetos

**Status:** baseline de handoff arquitetural; decisões implementadas, propostas e pendências são distinguidas ao longo do documento.  
**Escopo:** camada institucional RSBUILD do RSBUILD OS, acima dos workspaces operacionais dos clientes.  
**Repositório:** `symbeon-labs/rsbuild-finance-app`  
**Atualização:** 2026-12-13

## 1. Propósito

Este documento transfere o contexto arquitetural e operacional da camada RSBUILD responsável por desenvolver, organizar, acompanhar e governar o portfólio de projetos atendidos pela RSBUILD.

A camada RSBUILD é o plano institucional de controle e desenvolvimento. Ela coordena relações de projeto, planejamento, execução, entregas, evidências, decisões, capacidade de equipe e governança. Os workspaces operacionais permanecem como ambientes próprios de cada organização cliente, nos quais acontecem os processos e transações do negócio.

**Regra estrutural:** a RSBUILD governa o trabalho e a relação de entrega; cada workspace operacional governa a operação e os dados do respectivo tenant. A existência de um projeto no portfólio não funde esses contextos nem concede acesso geral ao workspace do cliente.

Este Handoff consolida decisões e linhagem. Não declara que toda capacidade descrita está implementada, homologada ou ativa em produção.

## 2. Modelo em camadas

A arquitetura deve ser entendida como planos relacionados, mas com autoridade e dados separados:

1. **Autoridade da plataforma Symbeon** — autoridade institucional de plataforma, concedida explicitamente e independente dos papéis organizacionais RSBUILD.
2. **Workspace institucional RSBUILD** — ambiente interno de direção, desenvolvimento, governança e administração do portfólio.
3. **Portfólio e governança de projetos** — camada transversal que representa projetos, relações com clientes, sprints, tarefas, dependências, entregáveis, evidências e acompanhamento.
4. **Workspaces operacionais dos tenants** — ambientes segregados de cada organização, com módulos, capacidades, memberships e dados próprios.
5. **Ambientes de execução e validação** — QA, Sandbox e Produção, cada qual sujeito a identidade, vínculo e entitlement explícitos; não são níveis de autoridade.

A camada de projetos conecta o trabalho institucional à organização cliente por referências e concessões delimitadas. Ela não é um workspace operacional alternativo e não deve replicar os módulos financeiros, fiscais, logísticos ou outros processos do cliente.

## 3. Workspace institucional RSBUILD

A navegação institucional foi organizada em sete núcleos, definidos no ADR-001:

| Núcleo | Responsabilidade |
|---|---|
| Visão Geral | Observabilidade e visão consolidada |
| Projetos e Sprints | Planejamento, execução e acompanhamento do portfólio |
| Sandbox | Experimentação, testes e validação |
| Agentes & IA | Gestão e supervisão operacional de agentes |
| Auditoria & Governança | Rastreabilidade, supervisão e controle transversal |
| Identidades & Permissões | Usuários, papéis e autorização |
| Central de Leads | Entrada institucional e relacionamento comercial |

A baseline congela a arquitetura de navegação, não significa que todas as capacidades estejam completas. Novas funções devem preferencialmente integrar um dos núcleos existentes; ampliar ou reorganizar a navegação exige revisão arquitetural.

O workspace institucional possui informação e autoridade próprias. Não deve herdar o seletor de módulos dos tenants como se fosse um cliente, nem exibir áreas institucionais em workspaces operacionais.

## 4. Portfólio: objeto e relação de projeto

O portfólio central representa projetos administrados pela RSBUILD e suas relações com organizações clientes. O modelo inicial contempla:

- organização gestora RSBUILD;
- organização cliente vinculada;
- projeto e seu estado;
- concessões de acesso por organização e por usuário;
- sprints com objetivo e critérios de conclusão;
- tarefas/atividades com responsável, prioridade, status e critérios de aceite;
- dependências, insumos e decisões externas;
- entregáveis e referências de evidência;
- dados de engajamento, demanda, horas e cobrança, quando habilitados pelo modelo B2B.

Mundo do Sabor e Hub Açaí foram os projetos iniciais registrados no portfólio, resolvidos por slugs canônicos e iniciados em estado `planning`. A criação desses registros não autoriza criar sprints, tarefas, horas, entregáveis ou aceite fictícios. O conteúdo oficial de cada plano deve ser preservado na sua origem e importado de forma rastreável.

O estado de um entregável não equivale, por si só, a aceite formal ou contratual do cliente. Aprovação, aceite, comentários e evidências contratuais só podem ser considerados disponíveis quando houver fluxo específico implementado e validado.

## 5. Fronteira entre portfólio e workspace operacional

A relação entre projeto e tenant deve permanecer explícita:

- O portfólio RSBUILD pode apresentar uma visão consolidada dos projetos autorizados à equipe institucional.
- Uma organização cliente só pode acessar o projeto que lhe foi concedido e apenas dentro do nível de leitura/escrita definido para aquele vínculo.
- Mundo do Sabor não pode visualizar o projeto Hub Açaí, e vice-versa.
- A concessão de acesso a um projeto não concede membership no workspace RSBUILD, nem acesso a outros projetos, organizações ou módulos operacionais.
- A concessão de acesso a um projeto não concede acesso aos dados financeiros, credenciais ERP, documentos ou transações do tenant. Esses dados permanecem sob as políticas e capacidades do workspace operacional.
- A camada RSBUILD não deve copiar dados operacionais do cliente para seu próprio domínio apenas para facilitar acompanhamento. Quando houver necessidade de integração, usar contratos e projeções mínimas, com finalidade e autorização explícitas.

**Atenção especial aos dados comerciais:** a PR #224 adicionou dados B2B de contrato, orçamento, demanda, horas e cobrança. Como a leitura PostgREST/RLS então expunha linhas completas, a própria PR removeu grants organizacionais existentes em projetos `client/collaboration` e documentou o risco de exposição de orçamento, taxas e valores faturados. Não reativar leitura organizacional ampla sem uma projeção segura e um contrato de dados revisado.

## 6. Identidade, papéis e autoridade

As seguintes dimensões não são intercambiáveis:

- **Platform Administrator (Symbeon):** autoridade explícita da plataforma. Não nasce de papel RSBUILD, e-mail, título, onboarding ou membership.
- **Papéis da organização RSBUILD:** `owner`, `admin`, `operator`, `viewer`, com alçadas limitadas à organização RSBUILD e às políticas existentes.
- **Concessão individual de projeto:** vínculo explícito do usuário com um projeto, com nível como `viewer` ou `contributor`.
- **Concessão organizacional de projeto:** vínculo explícito da organização cliente com o projeto; não equivale a membership individual nem concede acesso geral ao tenant.
- **Membership do tenant:** controla acesso ao workspace e às capacidades operacionais da organização.
- **Entitlements/capabilities:** habilitam domínios funcionais por organização e ambiente; não são papéis de usuário.
- **Acesso a ambiente:** QA, Sandbox e Produção são contextos distintos, não privilégios implícitos.

Regras de segurança:

1. Ser desenvolvedor não torna alguém administrador da RSBUILD.
2. Ser membro da RSBUILD não concede automaticamente acesso a todos os projetos.
3. Ser membro de um projeto não concede acesso aos dados operacionais do cliente.
4. Ser Platform Administrator não cria membership operacional em tenant.
5. Ser Owner/Admin RSBUILD não equivale a Platform Administrator Symbeon.
6. Onboarding, seleção de workspace ou título de interface não concedem autoridade.
7. Nenhum acesso deve ser inferido por fragmentos de e-mail, PIN estático, estado de navegador ou sinalização enviada pelo cliente.
8. Convites só criam vínculo após aceite autenticado e explícito; envio de convite não provisiona membership antecipadamente.

A PR #237 propõe alinhar a capacidade de contribuição por projeto e documentar o modelo de acesso. Ela permanece uma mudança independente em revisão; suas alterações não devem ser tratadas como já integradas à linha principal até que o merge seja confirmado.

## 7. Ciclo de desenvolvimento e governança do projeto

O ciclo de trabalho institucional deve ser rastreável de ponta a ponta:

1. **Entrada e enquadramento:** demanda chega por relacionamento institucional, contrato ou canal aprovado; registrar origem, organização, objetivo e responsável.
2. **Constituição do projeto:** associar organização gestora e cliente; definir escopo, contexto, responsáveis, estado inicial e concessões de acesso.
3. **Planejamento:** decompor o escopo em sprints, tarefas, dependências, critérios de conclusão, riscos e entregáveis.
4. **Execução:** atribuir responsáveis, atualizar status e registrar horas/demandas quando a capacidade estiver habilitada.
5. **Acompanhamento:** comparar plano, progresso, bloqueios, dependências, evidências e decisões; não converter ausência de atualização em conclusão.
6. **Validação e entrega:** vincular artefatos e evidências verificáveis; registrar pendências e aceite somente pelo mecanismo formal aplicável.
7. **Encerramento e continuidade:** consolidar resultado, pendências, decisões, histórico, responsáveis e próximos passos; preservar trilha e contexto para continuidade.

Cada transição de estado relevante deve possuir responsável e evidência compatíveis com o fluxo implementado. A interface pode facilitar o acompanhamento, mas o backend e o banco permanecem responsáveis por autorizar mutações e preservar integridade.

## 8. Governança transversal

A governança da camada RSBUILD abrange:

- **Identidade e autorização:** identidade autenticada, membership, papéis, concessões de projeto, capabilities e ambientes.
- **Rastreabilidade:** autoria, horário, contexto, alvo, ação, resultado e motivo quando aplicável.
- **Integridade:** relações válidas entre organização, projeto, sprint, tarefa, dependência e entregável.
- **Isolamento:** testes positivos e negativos entre RSBUILD, tenants, projetos e ambientes.
- **Gestão de mudanças:** PRs revisadas, migrations reproduzíveis, CI, testes de banco e homologação.
- **Agentes e IA:** capacidade técnica não equivale a autoridade; ferramentas, escopos, propostas e confirmações devem respeitar autorização humana e do servidor.
- **Continuidade:** documentação versionada, decisões arquiteturais, handoffs e ledger de PRs devem permitir que outra pessoa ou agente retome o trabalho sem depender de contexto informal.

A interface não é fronteira de segurança. Toda operação sensível precisa de autorização no servidor e enforcement no banco/RLS, com testes de negação para identidades sem concessão.

## 9. Ambientes, QA e promoção

QA, Sandbox e Produção devem ser tratados como contextos distintos, mesmo quando compartilham deploy ou infraestrutura. A promoção de código não promove automaticamente dados, memberships, credenciais, licenças, mapeamentos ou configurações entre tenants.

O QA pode ser um ambiente compartilhado entre engenharia e operação, mas o acesso deve ser mínimo, explícito e auditável. Amostras reais controladas devem manter classificação, proveniência, autorização, minimização, segregação, retenção e sanitização documentadas. Mutações de homologação devem ocorrer em cópia/tenant QA isolado, nunca na operação corrente.

Critérios de aceite devem usar estados explícitos — por exemplo, PENDENTE, EM VALIDAÇÃO e ACEITO — e evidências. CI reproduzível deve funcionar em banco vazio, sem depender de usuários ou organizações remotas previamente existentes. Seeds internos devem ser seguros e não criar organizações artificiais para satisfazer migrations.

Nenhum handoff ou merge comprova, isoladamente, que uma migration foi aplicada, que um fluxo foi homologado ou que a produção está liberada.

## 10. Linhagem de decisões e PRs

Esta tabela resume a linhagem relevante. O status indica o estado observado no GitHub no momento desta atualização; descrições de PR não substituem inspeção de código, CI ou homologação.

| Referência | Contribuição para a camada |
|---|---|
| ADR-001 | Congela os sete núcleos de navegação institucional e suas responsabilidades. |
| PR #40 (merged) | Estabelece portfólio central, projetos, concessões, sprints, tarefas, dependências, entregáveis e isolamento entre clientes. |
| PR #67 (merged) | Corrige identidade e alternância de workspaces QA; reforça identidade canônica de tenants. |
| PR #88 (merged) | Separa autoridade Symbeon Platform Admin da propriedade/administração organizacional RSBUILD e define entitlements por ambiente. |
| PR #174 (merged) | Organiza navegação institucional em Principal, Gestão, Governança e Comunicação; evita vazamento de itens institucionais para tenants. |
| PR #179 (merged) | Registra governança e classificação de amostras reais controladas para QA do Mundo do Sabor. |
| PR #217 (merged) | Restringe superfícies avançadas da Rubi e reforça verificações server-side de autoridade e convites. |
| PR #220 (merged) | Endurece governança institucional, auditoria, diretório cross-tenant e ciclo de convites com aceite autenticado. |
| PR #224 (merged) | Amplia o portfólio para colaboração B2B, demanda, horas e cobrança; remove grants organizacionais amplos diante do risco de exposição de dados comerciais. |
| PR #235 (open) | Evolução de onboarding de nova organização e base de promoção QA → operacional; não tratar como decisão integrada até merge. |
| PR #236 (open) | Execução de tarefas da Rubi com allowlist, proposta e auditoria; migration não aplicada conforme handoff da PR. |
| PR #237 (open) | Alinhamento de permissões de colaboração por projeto e handoff de acesso; não tratar como integrado até merge. |

Referências documentais existentes:
- `docs/ADR-001_CORE_WORKSPACE_V1.md`
- `docs/PROJECT_PORTFOLIO_ARCHITECTURE.md`
- `docs/EXECUTABLE_GOVERNANCE_ARCHITECTURE_v1.md`
- `docs/PLATFORM_GOVERNANCE_G01_ROLLOUT_RUNBOOK.md`
- `docs/WORKSPACE_EXPERIENCE_V1.md`
- `docs/ACCESS_CONTROL_HANDOFF.md` (introduzido na PR #237; sua presença na main depende do merge dessa PR)

PRs históricas devem ser lidas com seu estado real. PRs fechadas sem merge não constituem decisões incorporadas; PRs abertas são propostas em revisão. O ledger histórico pode conter datas de corte anteriores e não deve ser usado como fotografia atual sem reconciliação.

## 11. Capacidades implementadas, propostas e pendências

### Baselines incorporadas (conforme histórico de merge)
- Navegação institucional de sete núcleos (ADR-001).
- Portfólio central e estrutura de projeto/sprint/tarefa/dependência/entregável (PR #40).
- Separação de autoridade de plataforma e autoridade organizacional (PR #88).
- Separação visual entre workspace institucional e workspaces operacionais (PR #174 e decisões de experiência).
- Governança de convites e auditoria institucional (PR #220).
- Dados B2B de engajamento e cobrança com restrições de leitura organizacional (PR #224).

### Em revisão / não presumir como integrado
- Ajustes de onboarding e base de promoção QA → operacional (PR #235).
- Execução de tarefas da Rubi (PR #236).
- Alinhamento de contribuição por projeto e documentação detalhada de acesso (PR #237).

### Pendências de validação e evolução
- Homologar com identidades reais os fluxos de concessão, leitura, contribuição e revogação por projeto.
- Confirmar que viewers não conseguem executar mutações em nenhuma rota de escrita relacionada ao projeto.
- Confirmar que contributors ficam limitados ao projeto concedido e que a revogação é efetiva na próxima autorização.
- Resolver o contrato de dados para exposição de orçamento, taxas, horas e valores faturados a usuários clientes; não reativar grants amplos sem projeção segura.
- Revisar separadamente as superfícies de acesso a dados financeiros e os bypasses identificados em PRs específicas; este Handoff não declara esses problemas resolvidos.
- Completar mapeamento de capabilities e rotas conforme novos domínios forem adicionados.
- Formalizar o ciclo de aceite do cliente quando houver necessidade contratual.
- Manter ledger de PRs atualizado, com base/head, estado, dependências, checks e evidência de homologação.
- Confirmar aplicação de migrations por ambiente, sem inferir execução a partir de merge ou presença do arquivo no repositório.

## 12. Critérios para mudanças futuras

Toda PR que altere a camada institucional ou sua relação com workspaces deve responder:

1. A mudança pertence ao plano institucional RSBUILD, ao portfólio ou ao workspace operacional do tenant?
2. Qual organização, projeto e ambiente são afetados?
3. Qual identidade pode ler, contribuir, administrar ou revogar?
4. A concessão é explícita e limitada ao escopo necessário?
5. O fluxo mantém isolamento entre tenants e projetos?
6. A autorização é validada no servidor e no banco, não apenas na interface?
7. Dados comerciais e operacionais são minimizados e expostos por projeção adequada?
8. Há trilha de auditoria e teste negativo para ausência/revogação de acesso?
9. Migrations e seeds funcionam em banco vazio e são independentes de estado remoto não declarado?
10. O estado de implementação, CI, QA e rollout está descrito sem extrapolar as evidências?

Mudanças de arquitetura devem atualizar este Handoff e, quando alterarem uma decisão estrutural, registrar um ADR. Mudanças de autorização devem atualizar também o Handoff específico de controle de acesso.

## 13. Declaração de continuidade

A camada RSBUILD é o plano institucional que desenvolve e governa o portfólio de projetos acima dos workspaces operacionais. Ela organiza pessoas, projetos, planejamento, execução, entregas, evidências e controles sem absorver a operação dos clientes.

O princípio de continuidade é preservar uma única fonte de autoridade para cada domínio: a RSBUILD governa o trabalho e a relação de entrega; cada tenant governa sua operação; a plataforma Symbeon mantém sua autoridade explícita e separada. Toda integração entre essas camadas deve ser deliberada, mínima, auditável e testável.
