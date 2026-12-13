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


## 14. Complemento da auditoria histórica — PRs adicionais

A revisão ampliada do histórico do repositório identificou PRs anteriores que formam a fundação institucional e devem permanecer na linhagem do Handoff. Elas não estavam todas representadas na primeira versão da tabela.

| Referência | Estado observado | Contribuição e interpretação |
|---|---|---|
| PR #27 | merged | Hardening inicial da Zona Dev e de operações de baixa: remove heurísticas por fragmento de e-mail, PIN estático e autorização baseada em `sessionStorage`; estabelece autorização de engenharia por allowlist server-side. É antecedente de segurança, não o modelo atual completo de RBAC por projeto. |
| PR #59 | merged | Handoff da unidade mínima de atendimento institucional: transforma solicitações institucionais em inbox RSBUILD com leitura individual, status, responsável, notas internas e trilha. Antecedente direto da Central de Leads. |
| PR #70 | merged | Constrói o hub institucional da holding RSBUILD, separando workspaces oficiais, QA e Sandbox e mostrando apenas ambientes resolvidos por memberships autorizados. É fundação da experiência institucional como hub de acesso e administração. |
| PR #73 | merged | Institui a camada de governança institucional e módulos com escopo: separa RSBUILD dos módulos operacionais de clientes e documenta a esteira QA → pacote de evidências → Sandbox → homologação → promoção autorizada. O próprio texto da PR ressalva que o pipeline era especificação, não implementação integral. |
| PR #77 | merged | Separa a visão institucional da navegação de QA e Sandbox; move cartões de ambientes autorizados para a área Sandbox e preserva o contexto institucional. |
| PR #101 | merged | Handoff de experiência QA/Sandbox: distingue DEV, Sandbox, QA e Produção, seus objetivos e critérios; catálogo de capacidades é informativo e não concede licença. |
| PR #102 | merged | Separa catálogo institucional da holding do catálogo de capacidades comerciais dos tenants e preserva troca de workspace apenas entre organizações autorizadas. |
| PR #103 | merged | Formaliza Portões de Prontidão & Liberação Operacional: qualificação institucional, enquadramento técnico, homologação assistida e autorização operacional; teste concluído não libera capacidade automaticamente. |
| PR #108 | merged | Separa visão institucional de Agentes & IA do console técnico; restringe dados técnicos e API ao Owner institucional. Demonstra governança de informação por nível de autoridade. |
| PR #150 | merged | Cadastro de Relacionamentos V1: base multi-organização de relacionamentos e eventos auditáveis. É capacidade de relacionamento organizacional, relacionada à entrada/comercial, mas não deve ser confundida com o portfólio de projetos nem com um CRM completo. |
| PR #161 | merged | Cria o Intelligence Registry como catálogo canônico de agentes, LLMs e motores de decisão; cadastro não concede atribuição, acesso ou execução. |
| PR #162 | merged | Formaliza Assignment Layer e separação de autoridade: atribuição por organização, modalidade, ambiente e validade; conexões dependem de atribuição aprovada e ativa. |
| PR #163 | merged | Promove a camada de governança de inteligências para main, incluindo registro, atribuições, conexões, credenciais protegidas, auditoria e UI institucional. Não significa que provedores externos tenham sido ativados. |
| PR #165 | merged | Amplia a homologação da governança de inteligências com cenários negativos de autoridade, ambiente, atribuição e revogação. |
| PR #185 | merged | Define a Torre de Controle Executiva e a arquitetura de reporting do RSBUILD Intelligence; estabelece separação entre domínios financeiros e interpretação LLM de contexto analítico minimizado, sem execução financeira pela IA nessa fase. |
| PR #205 | merged | Incorpora instrumentos periciais, matriz de evidências e plano de homologação ponta a ponta. O próprio relatório registra riscos remotos ainda abertos e ausência de QA autenticado cross-tenant; não deve ser lido como certificação de segurança ou encerramento dos achados. |

### PRs relacionadas, mas não constitutivas da camada institucional

As PRs abaixo podem ser citadas em handoffs específicos, mas não devem ser tratadas como fundação da camada RSBUILD de desenvolvimento e governança de projetos:

- **PRs #115, #116 e #128:** enforcement de entitlements e controles de licenciamento nos workspaces operacionais. São importantes para a fronteira institucional/tenant, mas tratam primariamente de acesso a capacidades operacionais.
- **PR #150:** relacionamentos organizacionais; complementar à Central de Leads, não substitui gestão de projetos.
- **PRs #159 e #208:** Data Intake e políticas de Storage; capacidades de ingestão documental e segurança de arquivos, não a camada de portfólio em si.
- **PR #219:** escopo de eventos rotineiros de sessão da equipe RSBUILD na trilha dos workspaces clientes; reforça separação de auditoria institucional e operacional.
- **PR #223:** correção de parser OFX e deduplicação multi-conta, voltada à operação financeira; está fechada sem merge no inventário consultado, portanto não é decisão integrada.
- **PR #206:** documentação de bypass RBAC em reconciliação; permanece aberta em Draft e representa risco operacional específico não resolvido por este Handoff.
- **PRs #12, #14, #15, #19, #20, #21, #23, #25, #31, #33, #37, #66, #71, #89, #95, #104, #107 e #128:** o histórico contém branches/PRs fechadas sem merge, superseded ou propostas abertas. Não devem ser listadas como decisões incorporadas. Quando uma decisão foi reaplicada em outra PR merged, citar a PR efetivamente integrada (por exemplo, #71 foi superseded pela #72; #37 pelo ciclo reconstruído em #89/#220).

### Observação sobre estados do GitHub

O inventário consultado retorna PRs fechadas sem merge e PRs abertas como estados distintos. Uma PR pode estar `closed` e ainda assim nunca ter sido integrada. A linhagem deste documento considera `merged_at` como evidência de integração, e não apenas `state = closed`. Os status de PRs abertas devem ser rechecados antes de qualquer release deste Handoff.

## 15. Ajustes editoriais e de precisão identificados na revisão

1. A primeira tabela histórica deve ser lida em conjunto com o complemento acima; as PRs #59, #70, #73, #77, #101–103, #108, #150, #161–165, #185 e #205 são antecedentes importantes para compreender a formação da camada institucional.
2. A PR #73 definiu a arquitetura da esteira de homologação, mas explicitamente não implementou o pipeline completo. O Handoff deve preservar essa distinção.
3. A PR #163 promoveu governança de inteligências, mas não ativou integrações externas ou execução de modelos.
4. A PR #205 registrou achados e pendências de auditoria; não representa aprovação irrestrita do sistema.
5. As PRs #235–#238 permanecem em revisão no corte desta auditoria; não descrever suas alterações como comportamento já disponível em main.
6. A PR #238 é documental e não deve ser usada como prova de que permissões, fluxos, dados ou infraestrutura foram implementados.


## 16. Relação entre os três Handoffs complementares

As PRs #236, #237 e #238 formam três documentos de continuidade distintos e complementares. Cada uma deve manter seu próprio domínio de responsabilidade:

| PR | Handoff | Domínio de responsabilidade | Limite |
|---|---|---|---|
| #236 | Handoff de IA | Governança e execução de inteligências/agentes, capacidades, ferramentas permitidas, propostas, confirmação humana, auditoria e condições de ativação. | Não define o RBAC geral de usuários nem a arquitetura do portfólio de projetos. |
| #237 | Handoff de níveis de acesso | Identidade, autoridade de plataforma, papéis organizacionais, memberships, grants por projeto, níveis viewer/contributor, enforcement, isolamento e revogação. | Não define o ciclo de gestão do portfólio nem a governança funcional de agentes. |
| #238 | Handoff do ambiente de gestão de projetos e governança | Camada institucional RSBUILD, workspace de gestão, portfólio, projetos, sprints, tarefas, dependências, entregáveis, evidências, QA e governança do desenvolvimento acima dos workspaces operacionais. | Não substitui o contrato de execução de IA nem o Handoff específico de autorização. |

A relação é de composição, não de substituição:

- O ambiente de gestão de projetos (#238) organiza o trabalho, os projetos e a governança institucional.
- Os níveis de acesso (#237) determinam quem pode consultar, contribuir, administrar ou revogar acesso a cada escopo.
- A governança de IA (#236) determina como inteligências podem ser registradas, atribuídas e autorizadas a executar capacidades sob supervisão.

Quando uma funcionalidade atravessar os três domínios, a implementação deve respeitar os três Handoffs e apontar explicitamente qual regra governa cada decisão. Nenhum dos documentos, isoladamente, concede autorização ou comprova que uma funcionalidade está ativa em produção.

### Complemento de linhagem — navegação de governança e trilha de auditoria

| Referência | Estado observado | Contribuição | Limite |
|---|---|---|---|
| PR #214 | merged | Reorganiza a entrada em Governança/Torre de Controle, a ordem dos itens da trilha e restaura a superfície Equipe & Identidades. | Ajuste de navegação/UX; não comprova enforcement nem substitui RLS. |
| PR #219 | merged | Separa eventos rotineiros de sessão da equipe RSBUILD da trilha dos workspaces clientes. | Delimita escopo de auditoria; não concede acesso nem substitui a auditoria de ações de negócio. |

Essas referências complementam as PRs #174 e #220: navegação institucional, separação de eventos de sessão e proteção de superfícies de governança são controles distintos. Não devem ser apresentados como uma única implementação de autorização.
