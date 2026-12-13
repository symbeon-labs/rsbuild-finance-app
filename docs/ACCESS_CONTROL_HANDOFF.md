# RSBUILD OS — Handoff de Controle de Acesso

**Status:** consolidação de decisões e implementação em revisão.  
**Atualizado:** 13/12/2026  
**Repositório:** [symbeon-labs/rsbuild-finance-app](https://github.com/symbeon-labs/rsbuild-finance-app)  
**Escopo:** identidade, membership organizacional, autoridade de plataforma, concessões por projeto e autorização de sprints/tarefas.

## 1. Decisão central

A autorização do RSBUILD OS é composta por camadas com escopos distintos. Não devemos transformar identidade, papel organizacional, autoridade de plataforma, concessão de projeto, licença de capacidade ou permissão de ambiente em um único papel genérico.

Regra de governança:

> Ser desenvolvedor não torna alguém administrador da RSBUILD. Ter vínculo com a RSBUILD não concede acesso automático a todos os projetos. Ter acesso a um projeto não concede acesso ao workspace operacional ou aos dados financeiros de uma empresa cliente.

A regra padrão é negar acesso quando não houver concessão explícita. A interface apenas representa permissões; a fronteira real é composta pelas verificações server-side e pelas políticas RLS do banco.

## 2. Camadas de autorização

| Camada | Fonte de verdade | Finalidade |
|---|---|---|
| Identidade autenticada | Usuário Supabase Auth | Identificar quem está agindo |
| Membership organizacional | `organization_memberships` | Acesso ao workspace e papel dentro do tenant |
| Autoridade de plataforma | `is_platform_administrator()` / cadastro de administradores | Autoridade administrativa global da plataforma |
| Concessão individual de projeto | `project_memberships` | Acesso de uma pessoa a um projeto específico |
| Concessão organizacional de projeto | `project_organization_access` | Modelo reservado para futura colaboração B2B por organização |
| Capacidade/licença | `organization_capability_licenses` | Capacidades contratadas e habilitadas por ambiente |
| Ambiente | Concessões QA / produção / sandbox | Determinar onde uma capacidade pode ser usada |

Essas camadas não são intercambiáveis. `role_title`, perfil escolhido no onboarding, módulo preferido, endereço de e-mail, localStorage, sessionStorage e papéis simulados no cliente não são concessões de autorização.

## 3. Papéis organizacionais

A matriz RBAC implementada em `lib/permissions.ts` contém:

| Papel | Significado | Limite |
|---|---|---|
| `owner` | Responsável pela organização | Administra a organização dentro das alçadas permitidas; não recebe autoridade global automaticamente |
| `admin` | Administração da organização | Gerencia a operação e aprova ações permitidas no tenant |
| `operator` | Execução operacional | Executa atividades habilitadas; não administra membros nem concede capacidades |
| `viewer` | Consulta | Consulta informações para as quais recebeu autorização |

A hierarquia não deve ser tratada como uma escala universal. Cada ação protegida precisa aplicar sua própria regra.

## 4. Autoridade de plataforma

A autoridade de plataforma é independente dos papéis organizacionais e deve ser resolvida no servidor por `is_platform_administrator()`.

Nunca inferir autoridade global a partir de:
- papel `owner` ou `admin` de um tenant;
- cargo ou título profissional;
- fragmento, domínio ou substring de e-mail;
- estado visual da interface;
- preferência salva no navegador.

Restrições de identidade master aplicadas a superfícies específicas — como o canal avançado da Rubi — são regras de produto específicas. Não substituem o RBAC geral nem as concessões individuais de projeto.

Um administrador de plataforma não recebe automaticamente permissão de contribuição em um projeto apenas por possuir autoridade global. O acesso ao projeto continua sujeito às regras de projeto.

## 5. Níveis de acesso a projetos

A colaboração interna de desenvolvedores utiliza:

- `project_memberships`: concessão direta entre usuário e projeto;
- `access_level`: `viewer` ou `contributor`.

| Nível | Leitura do projeto | Criar/alterar sprints, tarefas, entregáveis e dependências |
|---|---:|---:|
| `viewer` | Sim | Não |
| `contributor` | Sim | Sim |

A concessão direta é limitada ao projeto. Ela não cria membership organizacional, não eleva o papel do usuário no tenant, não concede acesso a outros projetos e não libera acesso à operação do cliente.

### Regra para desenvolvedores

- Um usuário com papel RSBUILD `operator` pode entrar no ambiente de desenvolvimento, mas não herda escrita em todos os projetos.
- Para contribuir, precisa receber uma concessão direta `contributor` em `project_memberships`.
- Se receber `viewer`, pode consultar o projeto, mas não deve visualizar controles de escrita.
- RSBUILD `owner/admin` mantêm as alçadas existentes previstas pelas políticas RLS.

### Limite B2B

`project_organization_access` é um modelo separado, reservado para uma futura experiência de portal do cliente. A PR #224 removeu concessões existentes em projetos `client` e `collaboration` porque a leitura atual expõe linhas completas, incluindo orçamento, taxas e valores faturados.

Não emitir concessões organizacionais para projetos B2B antes de existir uma projeção segura de campos para o portal do cliente. O endpoint administrativo atual ainda aceita alvos do tipo organização; desabilitar essa mutação ou implementar uma projeção segura é um hardening separado registrado como pendência. Esta PR não cria nem amplia concessões organizacionais.

## 6. Contrato de enforcement

1. Autenticar com Supabase Auth em toda requisição protegida.
2. Resolver no servidor a membership organizacional real.
3. Resolver autoridade de plataforma pelo RPC server-side.
4. Resolver a concessão direta do usuário para o projeto específico.
5. Aplicar leitura e escrita no RLS e em qualquer rota que use service role.
6. Retornar capacidades efetivas por projeto para a interface; nunca usar um booleano organizacional global como substituto de concessão por projeto.
7. Registrar alterações de acesso e ações relevantes na trilha de auditoria.
8. A revogação deve valer na próxima checagem de autorização; estado em cache no navegador não é autoridade.

As rotas de sprint, tarefa, entregável e dependência usam o cliente Supabase autenticado e dependem do RLS. O endpoint do portfólio exige membership RSBUILD; o RLS continua filtrando as linhas de projeto. Para usuários que não são Platform Admin, o endpoint também restringe o resultado aos projetos com concessão explícita.

## 7. Histórico de decisões e linhagem de implementação

| Data | PR / migration | Decisão ou efeito | Interpretação atual |
|---|---|---|---|
| 04/11/2026 | [PR #12](https://github.com/symbeon-labs/rsbuild-finance-app/pull/12) — fechada sem merge | Proposta D02 de autenticação SSR Supabase, provisionamento multi-tenant, persistência, RLS e Storage privado | Pacote arquitetural histórico, não artefato de autorização incorporado por merge. Conferir o comportamento atual na main e nas migrations |
| 06/11/2026 | [PR #15](https://github.com/symbeon-labs/rsbuild-finance-app/pull/15) — fechada sem merge | Propôs console de observabilidade server-rendered com allowlist exata `RSBUILD_DEV_EMAIL` | Proposta histórica. Não tratar como mudança incorporada; a PR #27 é o hardening posterior relevante |
| 10/11/2026 | [PR #27](https://github.com/symbeon-labs/rsbuild-finance-app/pull/27) — merged | Removeu heurísticas por fragmentos de e-mail, PIN estático no navegador e autorização via sessionStorage; introduziu allowlist server-side; reforçou Owner/Admin nas ações de baixa | Hardening incorporado da Zona Dev. Não define a colaboração por projeto |
| 11/11/2026 | `20261111220000_project_portfolio_and_sprints.sql` | Criou portfólio, memberships de projeto, grants organizacionais, sprints, tarefas, dependências e entregáveis com RLS | Fundação do acesso por projeto |
| 17/11/2026 | `20261117000100_project_scoped_collaboration.sql` | Criou `can_read_rsbuild_project` e `can_operate_rsbuild_project`, separando leitura e contribuição | Enforcement inicial para grants individuais de projeto |
| 18/11/2026 | [PR #89](https://github.com/symbeon-labs/rsbuild-finance-app/pull/89) — fechada sem merge | Propôs ciclo de convite com membership somente após aceite verificado, expiração, revogação e auditoria | A PR não foi merged. As regras atuais de convite estão representadas por migrations e PRs posteriores, incluindo #217/#220 |
| 18/11/2026 | [PR #107](https://github.com/symbeon-labs/rsbuild-finance-app/pull/107) — fechada sem merge | Propôs disponibilidade de módulos dirigida por licença, escopo de ambiente e navegação fail-closed | A PR não foi merged. O modelo atual de capacidade/licença existe na main e permanece separado de grants de projeto |
| 28/11/2026 | `20261128000000_separate_platform_and_org_authority.sql` | Criou o cadastro separado de administradores de plataforma e `is_platform_administrator()`; moveu predicados de projeto para `app_private` com wrappers públicos SECURITY INVOKER | Separação canônica entre autoridade de plataforma e propriedade do tenant. Manter predicados privilegiados em `app_private` |
| 28/11/2026 | [PR #174](https://github.com/symbeon-labs/rsbuild-finance-app/pull/174) — merged | Corrigiu vazamentos de navegação entre holding e tenants e organizou o sidebar | Isolamento de navegação/UI; não substitui RLS nem autorização de API |
| 30/11/2026 | [PR #179](https://github.com/symbeon-labs/rsbuild-finance-app/pull/179) — merged | Classificou amostras QA do Mundo do Sabor e documentou proveniência, minimização, acesso, segregação e retenção | Contexto de governança de dados; não concede acesso nem comprova isolamento sozinho |
| 01/12/2026 | [PR #217](https://github.com/symbeon-labs/rsbuild-finance-app/pull/217) — merged | Restringiu canal avançado da Rubi e reforçou autorização de convites usando checks de Platform Admin | Fronteira específica de canal privilegiado e convites; não substitui permissões por projeto |
| 02/12/2026 | [PR #220](https://github.com/symbeon-labs/rsbuild-finance-app/pull/220) — merged | Protegeu governança, auditoria e convites multi-tenant | Preservar a separação entre administração de tenant e autoridade de plataforma |
| 11/12/2026 | [PR #224](https://github.com/symbeon-labs/rsbuild-finance-app/pull/224) — merged | Estendeu colaboração B2B, engajamento, demandas e horas; removeu grants organizacionais existentes enquanto não houver portal curado | Limite explícito: RLS expõe linhas completas, incluindo orçamento, taxas e valores faturados. Não conceder acesso a organizações clientes antes de uma projeção segura |
| 13/12/2026 | commit `268ff7da` | Desacoplou o onboarding de engenharia da seleção de módulos operacionais | Preferência de onboarding é UX; não concede permissão |
| 13/12/2026 | [PR #237](https://github.com/symbeon-labs/rsbuild-finance-app/pull/237) — `lib/project-access.ts`, API/UI do portfólio | Alinha os controles de contribuição à concessão direta de usuário por projeto; remove `operator` organizacional como permissão implícita de escrita. Não adiciona migration | Exige CI e homologação de grants diretos antes de qualquer afirmação de prontidão para produção |

### Trabalhos relacionados que permanecem separados

- [PR #206](https://github.com/symbeon-labs/rsbuild-finance-app/pull/206) documenta um bypass de autorização na conciliação. É uma fronteira financeira separada e não deve ser considerada corrigida por esta PR.
- [PR #104](https://github.com/symbeon-labs/rsbuild-finance-app/pull/104) endurece privilégios de tabelas públicas e default ACLs. É uma baseline de privilégios de banco separada, permanece aberta e não define a semântica de memberships de projeto.
- [PR #235](https://github.com/symbeon-labs/rsbuild-finance-app/pull/235) é uma mudança aberta de onboarding de novas empresas e promoção QA → operacional. Não tratar PR aberta como decisão de autorização incorporada.
- [PR #236](https://github.com/symbeon-labs/rsbuild-finance-app/pull/236) trata de execução de tarefas da Rubi e permanece fora do escopo deste Handoff.

## 8. Decisões que devem ser preservadas

- Não permitir auto-cadastro público que conceda membership organizacional.
- Convites e provisionamento de membership continuam explícitos e auditados.
- Escolher perfil no onboarding não eleva papel nem cria grant de projeto.
- Não autorizar por fragmento de e-mail, PIN estático, localStorage, sessionStorage ou papel simulado.
- `viewer` de projeto permanece somente leitura, mesmo quando o usuário é `operator` na organização.
- `contributor` só permite escrita no projeto diretamente concedido.
- Não conceder `project_organization_access` a organizações clientes em projetos B2B antes de uma projeção curada que remova campos comerciais; a rota administrativa atual ainda permite esse alvo e precisa de hardening separado.
- Organizações clientes permanecem isoladas; grant de projeto não implica acesso aos dados operacionais do cliente.
- Administração de plataforma é autoridade server-side distinta e não implica, por si só, contribuição em projetos.
- Escritas com service role devem executar checagem equivalente de autorização no servidor antes da mutação.

## 9. Pendências de validação e fora de escopo

- Concluir typecheck, testes unitários e build no HEAD da PR.
- Executar as suítes pgTAP/RLS relevantes em ambiente QA.
- Confirmar que viewer direto é bloqueado em todas as rotas de escrita (sprints, tarefas, entregáveis e dependências).
- Confirmar que contributor direto escreve somente no projeto concedido e perde acesso após revogação.
- Endurecer separadamente a API/RLS de concessão organizacional B2B ou implementar primeiro o portal com projeção segura.
- Revisar a visibilidade de orçamento, taxa horária, taxa por tarefa, valor faturado e demais metadados comerciais para usuários viewer/contributor. A projeção atual do portfólio contém esses campos; a PR #224 bloqueou grants organizacionais B2B até existir uma projeção curada.
- Revisar o bypass financeiro descrito nas PRs #206 e #104 com evidências próprias.

Esta PR não adiciona nem aplica migration no Supabase. Merge de código não comprova aplicação de banco nem homologação funcional em QA ou produção.
