<!--
README do RSBUILD OS.
Mantenha os estados de maturidade alinhados às evidências de implantação e homologação.
Não declarar uma funcionalidade como homologada apenas porque seu código foi integrado.
-->

<p align="center">
  <img src="public/brand/rsbuild-s-white.svg" alt="RSBUILD OS" width="96" />
</p>

<h1 align="center">RSBUILD OS</h1>

<p align="center">
  <strong>Central integrada de operações para holdings e distribuidoras</strong><br/>
  Inteligência financeira · Automação logística · Governança corporativa
</p>

<p align="center">
  <img alt="Next.js 15" src="https://img.shields.io/badge/Next.js-15.5-black?logo=nextdotjs&logoColor=white" />
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-Strict-3178C6?logo=typescript&logoColor=white" />
  <img alt="Supabase" src="https://img.shields.io/badge/Supabase-PostgreSQL-3FCF8E?logo=supabase&logoColor=white" />
  <img alt="License" src="https://img.shields.io/badge/License-Proprietary-red" />
</p>

---

## 1. Produto e visão

**RSBUILD OS — governança e coordenação para operações empresariais.**

O RSBUILD OS é uma camada complementar de coordenação, governança e verificação que conecta informações e processos distribuídos entre bancos, ERPs e sistemas operacionais. Seu objetivo é ampliar a visibilidade, a rastreabilidade e a capacidade de acompanhamento das operações sem exigir a substituição dos sistemas existentes.

- **RSBUILD — site institucional:** [rsbuild.com.br](https://rsbuild.com.br)
- **RSBUILD OS — apresentação institucional:** [rsbuild-os.vercel.app/institucional](https://rsbuild-os.vercel.app/institucional)

### Frentes de atuação

As frentes abaixo representam a organização funcional e a direção do produto. A menção a uma frente não significa que todas as suas capacidades estejam disponíveis ou homologadas em todos os ambientes.

1. **Finanças e integridade operacional** — organizar dados financeiros, importações, movimentações e indicadores.
2. **Reconciliação e conectividade** — relacionar registros entre bancos, ERPs e processos, preservando decisões e evidências.
3. **Logística e execução** — conectar pedidos, entregas e comprovantes à cadeia operacional.
4. **Governança, auditoria e inteligência** — estruturar permissões, rastreabilidade, controles e apoio à decisão.

### Princípios de produto

- **Complementar, não substitutivo:** integra-se ao ecossistema existente em vez de substituir universalmente o ERP.
- **Evidência antes de intervenção:** decisões e mudanças relevantes devem ser rastreáveis.
- **Governança por organização:** acesso e capacidades respeitam organização, permissões e contexto operacional.
- **Evolução por etapas:** capacidades avançam conforme implementação, implantação e validação comprovadas.

---

## 2. Módulos e organização funcional

A plataforma organiza suas capacidades em quatro módulos operacionais e uma camada transversal de coordenação executiva.

### 2.1 Finanças e Caixa

Capacidades do domínio financeiro:

- **Ingestão de extratos:** processamento de arquivos OFX e CSV, com normalização de dados bancários.
- **Movimentações e fluxo de caixa:** consulta de movimentações com filtros por período, conta e categoria, conforme disponibilidade do ambiente.
- **Indicadores gerenciais:** entradas, saídas e resultado líquido do período, quando há dados e critérios de classificação suficientes.
- **Rastreabilidade de importações:** acompanhamento de arquivos e lotes, com mecanismos de deduplicação.
- **Relatórios gerenciais:** demonstrativos e visões financeiras conforme regras e dados configurados para a organização.

### 2.2 Reconciliação e Baixas

- **Correspondência assistida:** cruzamento entre movimentações bancárias e títulos financeiros.
- **Tratamento de divergências:** classificação de correspondências e situações que exigem análise humana.
- **Encargos e deduções:** cálculo conforme regras implementadas e dados disponíveis.
- **Baixas em lote:** preparação de arquivos ou operações para registro no ERP.
- **Decisões persistidas:** registro de decisões e vínculos de liquidação nos fluxos que utilizam essa capacidade.

A disponibilidade de cada formato de importação e exportação depende do fluxo implementado e da homologação do respectivo layout. Exportação OFX e exportações CSV de baixas/títulos são operações distintas e não devem ser tratadas como um único formato.

### 2.3 Logística e Expedição

- **Pedidos estruturados:** organização de informações de pedidos recebidos por canais integrados.
- **Canhotos e comprovantes:** registro e conferência de comprovantes de entrega.
- **Métricas operacionais:** indicadores de cobertura e conformidade, conforme dados e integrações disponíveis.

A existência de componentes ou parsers não comprova, por si só, integração ativa com todos os canais de mensageria, OCR ou sistemas externos.

### 2.4 Auditoria e Governança

- **Trilha de auditoria:** registro de eventos relevantes com ator, organização, horário e metadados, nos fluxos instrumentados.
- **Eventos de sessão e acesso:** rastreabilidade de eventos de autenticação e de tentativas de acesso negado quando registrados pelos serviços correspondentes.
- **Gestão de permissões:** aplicação de regras de autorização por organização e papel.
- **RS Guardião:** direção de produto para diagnóstico operacional e apoio à governança com participação humana (HITL).

Não interpretar “trilha de auditoria” como garantia de imutabilidade criptográfica ou inviolabilidade absoluta. As propriedades efetivas dependem da implementação, das permissões de banco, da retenção e dos controles de infraestrutura.

### 2.5 Camadas transversais

**Cadastro de relacionamentos**

O domínio contempla cadastro por organização de clientes, fornecedores, transportadoras, parceiros e outros relacionamentos, com classificações, pesquisa, ciclo de vida e histórico de alterações.

O código da V1 foi integrado à branch principal. A documentação de implementação registra que a aplicação controlada da migration no Supabase e a homologação funcional autenticada nos ambientes Mundo do Sabor QA e Hub Açaí QA são etapas separadas. Portanto, integração de código não deve ser interpretada como liberação operacional.

**Torre de Controle Executiva**

A Torre de Controle é a camada de governança da holding. Sua proposta funcional reúne:

- Visão executiva consolidada das organizações.
- Indicadores operacionais agregados.
- Diretório de identidades, convites e permissões.
- Observabilidade de eventos e capacidades habilitadas.
- Sprint Zone para acompanhamento de projetos e entregas de tecnologia.

A Torre de Controle não substitui os workspaces operacionais. A visibilidade consolidada e as ações administrativas devem respeitar os contratos de acesso e os limites de dados de cada organização.

---

## 3. Estados de maturidade e ambientes

Os estados de maturidade devem ser atribuídos por funcionalidade e por ambiente. Um módulo não deve ser considerado integralmente homologado apenas porque parte do seu código foi integrada.

| Estado | Significado |
|---|---|
| **Planejado** | Capacidade prevista no roadmap, ainda sem implementação disponível. |
| **Em desenvolvimento** | Implementação em andamento. |
| **Implementado** | Código integrado; implantação e validação funcional ainda podem estar pendentes. |
| **Disponível em QA** | Funcionalidade implantada em ambiente de testes. |
| **Homologado em QA** | Fluxos e critérios de aceite executados e aprovados no ambiente QA identificado. |
| **Disponível em produção** | Funcionalidade implantada no ambiente operacional correspondente. |
| **Homologado em produção** | Critérios operacionais definidos foram executados e aprovados em produção. |

### Matriz de evidência

O estado deve ser documentado com, no mínimo:

- Funcionalidade e organização/tenant.
- Ambiente e versão/commit implantado.
- Migration ou configuração necessária.
- Casos de teste executados e resultado.
- Evidência de persistência/releitura quando aplicável.
- Responsável e data da homologação.

**Atenção:** este README descreve a arquitetura e as capacidades do produto; não substitui os registros de implantação e homologação de cada ambiente. Consulte os documentos de QA e os registros de release antes de afirmar que uma funcionalidade está homologada ou liberada para operação.

---

## 4. Arquitetura

O sistema é composto por uma aplicação web, serviços de domínio, persistência relacional e integrações externas. O diagrama abaixo representa a organização lógica; não implica que todos os conectores ou fluxos estejam ativos em cada ambiente.

~~~text
┌─────────────────────────────────────────────────────────────┐
│                    CLIENTE (Browser / PWA)                  │
│          Next.js App Router · React · TypeScript            │
│             Workspaces · Sidebar · Topbar                   │
└────────────────────────────┬────────────────────────────────┘
                             │ HTTPS / sessão autenticada
                             ▼
┌─────────────────────────────────────────────────────────────┐
│                 APLICAÇÃO E CAMADA DE API                   │
│       Autenticação · Autorização por organização             │
│       Route Handlers · Validação · Limites de requisição     │
├─────────────────────────────────────────────────────────────┤
│                    SERVIÇOS DE DOMÍNIO                      │
│     Finanças · Reconciliação · Pedidos · Entregas             │
│           Permissões · Auditoria · Projetos                  │
└───────────────┬──────────────────────┬──────────────────────┘
                │ SQL / RLS            │ APIs / Webhooks
                ▼                      ▼
       ┌──────────────────┐    ┌────────────────────────┐
       │ Supabase         │    │ Sistemas externos     │
       │ PostgreSQL       │    │ Bancos · ERPs         │
       │ Auth · RLS       │    │ Mensageria · Serviços │
       └──────────────────┘    └────────────────────────┘
~~~

### Stack tecnológica

| Camada | Tecnologia |
|---|---|
| Frontend | Next.js 15.5, React 19, TypeScript |
| Estilização | Tailwind CSS v4 |
| Backend | Next.js Route Handlers e serviços de domínio |
| Banco de dados | Supabase PostgreSQL |
| Autenticação | Supabase Auth com sessão baseada em cookies |
| Autorização | Controles por organização, membership e papel |
| Persistência e isolamento | PostgreSQL, políticas RLS e validações server-side |
| Deploy | Vercel |
| Testes | Testes Node.js e testes de banco pgTAP |

O runtime efetivo de cada rota depende de sua configuração. Não se deve presumir que toda a aplicação ou todos os handlers executem no Edge Runtime.

---

## 5. Multi-tenancy e controle de acesso

O modelo de domínio separa a camada de governança da holding dos workspaces operacionais das organizações clientes.

- **Control Tower Workspace:** camada de governança e observabilidade da RSBUILD.
- **Operational Workspace:** contexto de trabalho de uma organização cliente, com dados e permissões próprios.

O acesso aos dados deve ser controlado por autorização server-side e pelas políticas de Row Level Security (RLS) aplicáveis. A existência de uma visão consolidada da holding não deve ser interpretada como acesso irrestrito aos dados operacionais brutos dos tenants.

### Papéis organizacionais

| Papel | Responsabilidade geral |
|---|---|
| **Owner** | Administração da organização e gestão de seus workspaces. |
| **Admin** | Gestão administrativa e aprovações conforme as permissões configuradas. |
| **Operator** | Execução de operações autorizadas, como importações e registros. |
| **Viewer** | Consulta e conferência, sem permissões de escrita operacional. |

As permissões efetivas devem ser conferidas na matriz de autorização e nos controles implementados no backend. O papel, isoladamente, não substitui verificações específicas de cada operação.

### Acesso a projetos

O portfólio de projetos pode utilizar concessões de acesso individuais ou organizacionais:

| Tipo | Escopo |
|---|---|
| **Pessoal** (<code>project_memberships</code>) | Acesso concedido a uma pessoa específica. |
| **Organizacional** (<code>project_organization_access</code>) | Acesso concedido aos membros da organização cliente do projeto. |

A gestão dessas concessões deve respeitar as permissões administrativas da RSBUILD e gerar rastreabilidade conforme os fluxos instrumentados.

### White-label

A configuração por organização pode contemplar:

- Razão social e logotipo.
- Cor de acento da marca.
- Módulos habilitados conforme contrato e configuração.

---

## 6. Estrutura do projeto

~~~text
rsbuild-finance-app/
├── app/
│   ├── api/                    # Route Handlers da aplicação
│   ├── components/
│   │   ├── admin/              # Administração, branding, auditoria e acessos
│   │   ├── auth/               # Autenticação e onboarding
│   │   ├── executive/          # Torre de Controle e visão executiva
│   │   ├── finance/            # Finanças, movimentações, DRE e baixas
│   │   ├── logistics/          # Pedidos e comprovantes
│   │   ├── relationships/      # Cadastro de relacionamentos
│   │   ├── projects/           # Portfólio e projetos
│   │   └── shell/              # Sidebar, Topbar e seleção de workspace
│   ├── types/                  # Tipos de workspace e organização
│   ├── workspaces/
│   │   ├── control-tower-workspace.tsx
│   │   └── operational-workspace.tsx
│   └── enterprise-workspace.tsx
├── lib/
│   ├── api/                    # Autorização, auditoria e limites
│   ├── supabase/               # Clientes Supabase
│   ├── finance.ts              # Parser e domínio financeiro
│   ├── reconciliation.ts       # Motor de reconciliação
│   ├── delivery.ts             # Domínio de comprovantes
│   ├── orders.ts                # Parser e domínio de pedidos
│   ├── permissions.ts          # Regras de autorização
│   └── finance-persistence.ts  # Persistência financeira
├── supabase/
│   ├── migrations/             # Evolução versionada do banco
│   └── tests/                  # Testes pgTAP
├── tests/                      # Testes automatizados Node.js
├── docs/                       # Arquitetura, domínio e QA
└── public/brand/               # Marca e ativos visuais
~~~

A estrutura acima é um mapa de alto nível. Para a relação completa de rotas, módulos e arquivos, consulte o código-fonte.

---

## 7. Desenvolvimento local

### Pré-requisitos

- Node.js 22 ou superior.
- npm.
- Projeto Supabase configurado.
- Variáveis de ambiente correspondentes ao ambiente local.

### Instalação

~~~bash
git clone https://github.com/symbeon-labs/rsbuild-finance-app.git
cd rsbuild-finance-app

npm install
cp .env.example .env
# Configure as variáveis necessárias no arquivo .env

npm run dev
~~~

A aplicação de desenvolvimento estará disponível em <http://localhost:3000>.

### Comandos

| Comando | Descrição |
|---|---|
| <code>npm run dev</code> | Servidor de desenvolvimento |
| <code>npm run build</code> | Build de produção |
| <code>npm run start</code> | Execução do build |
| <code>npm run typecheck</code> | Verificação estática TypeScript |
| <code>npm test</code> | Testes Node.js |
| <code>npm run omie:smoke</code> | Smoke test somente leitura do Omie. Exige <code>OMIE_APP_KEY</code> e <code>OMIE_APP_SECRET</code> no ambiente e imprime só contagens. Ver <code>docs/finance/OMIE_READ_ONLY.md</code>. |

### Validação local

~~~bash
npm run typecheck
npm test
npm run build
~~~

A aprovação desses comandos não substitui testes funcionais autenticados nos ambientes QA nem a homologação operacional.

---

## 8. Segurança e integridade

A aplicação combina autenticação, autorização por organização, controles de banco e validações de domínio. Os controles efetivos devem ser avaliados em conjunto; nenhum mecanismo isolado representa garantia absoluta de segurança.

| Área | Abordagem documentada |
|---|---|
| Autenticação | Supabase Auth e sessão baseada em cookies HttpOnly, conforme configuração |
| Autorização | Verificações de origem, organização, membership e papel nos fluxos aplicáveis |
| Isolamento de dados | Políticas RLS e autorização server-side |
| Limites de requisição | Mecanismo de rate limiting nos endpoints instrumentados |
| Auditoria | Registro de eventos relevantes nos fluxos instrumentados |
| Valores financeiros | Uso de centavos inteiros nos fluxos de persistência financeira correspondentes |
| Importação | Validação de arquivos e mecanismos de deduplicação nos fluxos implementados |

Não interpretar esta seção como certificação, auditoria independente ou declaração de conformidade. A cobertura de cada controle depende da rota, tabela, configuração e ambiente avaliados.

---

## 9. Testes

Uma execução de validação registrada em **25/11/2026** reportou:

- 162 testes Node.js.
- 199 verificações pgTAP, distribuídas em 13 arquivos SQL.
- 361 verificações aprovadas no total naquela execução.

Esses números são um registro histórico daquela execução, não um indicador dinâmico do estado atual da branch.

As suítes Node.js documentadas incluem:

| Suíte | Escopo |
|---|---|
| <code>finance-import.test.ts</code> | Parser OFX/CSV, normalização e saldos |
| <code>finance-persistence.test.ts</code> | Conversão entre reais e centavos e persistência |
| <code>reconciliation.test.ts</code> | Matching, encargos e baixa em lote |
| <code>delivery.test.ts</code> | Comprovantes e métricas |
| <code>orders.test.ts</code> | Parser de pedidos |
| <code>permissions.test.ts</code> | Papéis e permissões |
| <code>internal-transfers.test.ts</code> | Transferências entre contas |
| <code>workspace.test.ts</code> | Workspaces, módulos e organização |

Os testes pgTAP cobrem políticas e regras de banco descritas nas suítes em <code>supabase/tests/</code>. Consulte a execução de CI mais recente para obter os resultados atuais.

---

## 10. Documentação relacionada

| Documento | Conteúdo |
|---|---|
| [Arquitetura e Decisões](docs/ARQUITETURA_INFRAESTRUTURA_E_DECISOES.md) | Topologia e decisões técnicas |
| [RS Guardião](docs/AGENTE_RS_SKILL.md) | Governança e auditoria |
| [Roadmap](docs/ROADMAP.md) | Evolução do produto |
| [Contrato de Integração](docs/INTEGRATION_CONTRACT.md) | Contratos de API e payloads |
| [Modelo de Domínio F01](docs/F01_DOMAIN_MODEL.md) | Entidades e regras de negócio |
| [Modelo Lógico de Dados](docs/F01_LOGICAL_DATA_MODEL.md) | Modelo relacional |
| [Modelo Físico de Dados](docs/F01_PHYSICAL_DATA_MODEL.md) | Migrations e índices |
| [Matriz de Capacidades](docs/D02_CAPABILITY_MATRIX.md) | Capacidades e diagnóstico técnico |
| [Tenant Onboarding](docs/TENANT_ONBOARDING.md) | Provisionamento de organizações |
| [Portfólio de Projetos](docs/PROJECT_PORTFOLIO_ARCHITECTURE.md) | Arquitetura da Sprint Zone |
| [Brand Assets](docs/BRAND_ASSETS.md) | Identidade visual e ativos |
| [QA — Homologação Financeira](docs/qa/FINAL_FINANCE_HOMOLOGATION.md) | Procedimentos e resultados de homologação financeira |
| [Importação e Exportação — Homologação V1](docs/qa/IMPORT_EXPORT_HOMOLOGATION_V1.md) | Matriz de testes de importação e exportação |
| [Cadastro de Relacionamentos — V1](docs/cadastro-relacionamentos/v1-scope.md) | Escopo e regras do domínio |
| [Sistema de Ícones RSBUILD](app/components/rsbuild-icons/README.md) | Biblioteca vetorial interna e regras de uso |
| [Cruzamento README × Implementação](docs/README_IMPLEMENTATION_CROSSWALK.md) | Verificação estática das afirmações do README contra o código |

---

## 11. Roadmap de evolução

O roadmap expressa a direção de evolução do produto. Os itens planejados não devem ser interpretados como funcionalidades disponíveis.

| Ciclo | Foco | Direção |
|---|---|---|
| **01 — Fundação e Finanças** | Finanças e reconciliação | Estruturação de dados, ingestão, persistência, matching e relatórios. |
| **02 — Conectividade** | Integrações ERP | Evolução de conectores, APIs e webhooks para reduzir operações manuais. |
| **03 — Logística avançada** | Pedidos e comprovantes | Evolução de captura documental, conferência e integração operacional. |
| **04 — Governança cognitiva** | Auditoria e RS Guardião | Ampliação de alertas, diagnóstico e apoio à decisão com supervisão humana. |
| **05 — Expansão** | Multi-ERP e novas verticais | Evolução de conectores e suporte a novos contextos empresariais. |

O status de cada entrega deve ser mantido na documentação de roadmap e nos registros de release, com evidências de implementação e validação.

---

## 12. Licença e autoria

Software proprietário. Todos os direitos reservados.

Desenvolvido por [Symbeon Labs](https://github.com/symbeon-labs) para a holding RSBUILD.

<p align="center">
  <sub>Engenharia e arquitetura por <strong>Symbeon Labs</strong> · 2026</sub>
</p>
