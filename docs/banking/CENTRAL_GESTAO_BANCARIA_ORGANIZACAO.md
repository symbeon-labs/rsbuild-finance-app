# Central de Gestão Bancária — Organização da Frente

**Status:** decisão arquitetural aceita; documentação de referência em atualização contínua.  
**Data de atualização:** 22/12/2026.  
**Reconciliação:** revisado contra `main` em `82ba686` (#351); #266 mergeado em 20/12/2026; este documento permanece arquitetural e não declara homologação funcional das capacidades ainda pendentes.  
**Escopo desta PR:** consolidação documental. Não implementa mudanças de runtime, schema ou dados.

## 1. Decisão de produto

O módulo principal passa a se chamar **Central de Gestão Bancária**.

O conceito anterior de **Ciclo Mensal** deixa de nomear o módulo. Ele permanece como uma funcionalidade transversal de consulta por competência e acompanhamento do fechamento.

A Central deve representar uma área permanente de gestão das instituições financeiras, contas, extratos e movimentações da organização — não uma rotina limitada ao fechamento mensal.

## 2. Objetivos

- Centralizar a visão operacional das contas e instituições financeiras.
- Organizar o histórico de extratos e suas importações.
- Permitir importações recorrentes (inclusive diárias), sem exigir um arquivo por dia.
- Oferecer acesso claro à Mesa de Conciliação e às operações em lote.
- Permitir consulta por conta, instituição e período/competência.
- Preservar isolamento multi-tenant, autorização por workspace e trilha de auditoria.
- Reutilizar os motores existentes, sem duplicar regras de importação ou conciliação na interface.

## 3. Arquitetura funcional proposta

```text
CENTRAL DE GESTÃO BANCÁRIA
│
├── 01. VISÃO GERAL
│
├── 02. INSTITUIÇÕES E CONTAS
│   ├── Instituições financeiras
│   ├── Contas bancárias
│   ├── Contas digitais / instituições de pagamento
│   └── Outras contas financeiras
│
├── 03. EXTRATOS
│   ├── Todos os extratos
│   ├── Por instituição
│   ├── Por conta
│   └── Por período
│
├── 04. MESA DE CONCILIAÇÃO
│   ├── Pendentes
│   ├── Conciliados
│   ├── Divergências
│   └── Revisão manual
│
├── 05. OPERAÇÕES EM LOTE
│
└── 06. HISTÓRICO E AUDITORIA
```

Esta é a organização-alvo aprovada. A navegação já foi parcialmente alinhada pela sequência operacional de Conciliação; a Central deve consolidar os pontos de entrada existentes sem duplicar telas ou motores. Toda evolução deve ser confrontada com componentes, permissões e rotas reais antes de qualquer mudança.

## 4. Ciclo Mensal como dimensão transversal

O Ciclo Mensal será um filtro/visão temporal, não um módulo-raiz.

Deve permitir:
- selecionar competência mensal;
- selecionar período personalizado;
- consultar extratos e movimentações abrangidos pelo período;
- acompanhar pendências e estado de fechamento, quando esse fluxo estiver suportado pelo domínio.

O filtro não deve limitar a ingestão: um extrato pode cobrir um dia, vários dias ou períodos sobrepostos.

## 5. Organização de instituições, contas e extratos

A experiência deve distinguir conceitualmente:

1. **Instituição financeira:** banco, instituição de pagamento, plataforma ou outro provedor.
2. **Conta financeira:** conta pertencente à organização, com identificação, titularidade e situação.
3. **Importação/extrato:** registro de cada arquivo recebido e de seu processamento, preservando a origem e o histórico.

Essa distinção é conceitual nesta etapa. Não implica que já existam tabelas ou registries com esses nomes no schema atual. Antes de propor migrations, auditar as entidades, constraints, RLS, RPCs e relacionamentos existentes.

### Requisitos de experiência

- Navegar da instituição para suas contas e da conta para seus extratos.
- Identificar titularidade e natureza da conta; não misturar automaticamente contas PF e PJ.
- Aceitar bancos tradicionais, contas digitais, instituições de pagamento e plataformas financeiras.
- Exibir, quando disponíveis, período coberto, data de envio, arquivo de origem, quantidade de movimentações, status de processamento e resultado da conciliação.
- Preservar o arquivo original e o histórico das importações; não sobrescrever silenciosamente importações anteriores.

## 6. Importações recorrentes e integridade

O fluxo conceitual é:

```text
CONTA
  → RECEBIMENTO DO EXTRATO
  → VALIDAÇÃO DO ARQUIVO
  → IDENTIFICAÇÃO DAS MOVIMENTAÇÕES
  → DETECÇÃO DE SOBREPOSIÇÕES / DUPLICIDADES
  → DISPONIBILIZAÇÃO PARA CONCILIAÇÃO
  → REVISÃO / DECISÃO
  → ACOMPANHAMENTO DO FECHAMENTO
```

Requisitos:
- Importações repetidas e períodos sobrepostos devem ser tratados de forma idempotente.
- A identidade da movimentação deve ser estável e considerar as limitações de cada formato/fonte.
- Duplicidade detectada não deve provocar descarte silencioso: manter evidência e resultado auditável.
- Importar extrato não equivale a conciliar, aprovar ou liquidar uma movimentação.
- Falhas de validação ou persistência devem permanecer visíveis e rastreáveis.

## 7. Separação de responsabilidades

| Camada | Responsabilidade |
|---|---|
| Central de Gestão Bancária | Navegação, organização, filtros e visão operacional. |
| Pipeline de importação | Recepção, validação, normalização e persistência segura. |
| Motor de conciliação | Geração de candidatos, correspondências e divergências conforme contrato vigente. |
| Decisão / liquidação | Ações transacionais específicas, com alçadas e invariantes próprias. |
| Ciclo Mensal | Recorte temporal e acompanhamento do fechamento. |
| Auditoria | Evidências e histórico de eventos, decisões e operações. |

A interface deve orquestrar os serviços existentes por seus contratos. Não deve reimplementar matching, deduplicação, autorização ou transações financeiras no cliente.

## 8. Estado de implementação conhecido em 20/12/2026

Esta seção separa decisões arquiteturais de evidências de implementação. Não representa homologação integral da Central.

### Implementações já incorporadas à main

- A navegação da Central segue a ordem do processo em três trabalhos: **Entradas** (títulos Omie + extrato) → **Conciliar** (mesa única, lote dentro) → **Fechamento** (documentos por competência). Rotas antigas (`importacoes`, `baixas`, `operacoes-lote`) seguem acessíveis e caem na página do trabalho; não há item de menu chamado Ciclo Mensal.
- O nome **Central de Gestão Bancária** é o nome canônico do agrupamento na biblioteca de nomes (`lib/platform-names.ts`), no menu do módulo e na busca da Central. A licença continua sendo a de reconciliação — renomear não muda acesso nem permissão.
- **Ciclo Mensal transversal:** o seletor de período do topo atravessa Entradas, Conciliar e Fechamento (persistido por organização). Período de um mês vira competência (`lib/monthly-cycle.ts`) e recorta os documentos do Fechamento; recorta também Caixa, Lançamentos, lote e Resultado. Por desenho, **não** limita a ingestão nem filtra a mesa de conciliação: pendentes nunca somem por causa do período.
- Operações em lote, Importações e Fechamento exigem o módulo/licença de reconciliação, em vez do módulo financeiro.
- A integração Omie enriquece títulos com dados de clientes, categorias, contas correntes e informações complementares disponibilizadas pela API.
- O gate de sincronização Omie foi promovido para o tenant operacional **Mundo do Sabor** após homologação FIN-001..008 no respectivo QA. Outros tenants operacionais não são promovidos automaticamente.

### Fluxos e responsabilidades da Central

- **Integração Omie:** origem de títulos a pagar e a receber, por sincronização autorizada.
- **Importações:** entrada de extratos bancários, incluindo arquivos OFX/CSV, sujeita aos contratos de identidade, idempotência e auditoria.
- **Conciliação bancária:** cruzamento entre movimentos bancários e registros financeiros, com tratamento de correspondências e divergências.
- **Títulos e baixas:** acompanhamento dos títulos de contas a pagar/receber e suas operações de baixa.
- **Operações em lote:** operações de conciliação/baixa sob o módulo de reconciliação.
- **Fechamento:** documentos por competência, recortados pelo Ciclo Mensal transversal; o processamento de cada arquivo continua separado e com confirmação.

### Capacidades que exigem validação ou evolução específica

- Cruzamento explícito de contas e taxas bancárias.
- Tratamento de taxas e recebíveis de administradoras/adquirentes, incluindo SafraPay.
- Histórico completo de importações e proveniência por execução.
- Conciliação entre títulos Omie e extratos importados, incluindo parciais, agrupamentos e exceções.
- Indicadores consolidados da Central, respeitando escopo de organização e custo das consultas.

A existência de uma tela, menu ou dado enriquecido não comprova, por si só, a homologação de todo o fluxo correspondente.

### Governança da Rubi

A Rubi é uma camada de inteligência governada que pode apoiar análise, explicação, classificação e preparação de ações. Não substitui autorização, regras determinísticas, motores financeiros, transações, alçadas ou trilhas de auditoria. Proposta, aprovação humana e execução devem permanecer estados distintos e verificáveis.

## 9. Escopo desta frente

### Incluído nesta etapa de organização
- Consolidar nomenclatura e arquitetura de navegação.
- Mapear a implementação atual e os fluxos já existentes.
- Mapear schema, APIs, RPCs, RLS e contratos relacionados a contas, importações e conciliação.
- Identificar lacunas entre o estado atual e a experiência-alvo.
- Definir sequência incremental de implementação e critérios de homologação.

### Fora do escopo desta PR
- Alterações de runtime/UI.
- Renomeação imediata de rotas, tabelas ou APIs.
- Criação ou alteração de migrations.
- Escritas ou ajustes em Supabase remoto.
- Reprocessamento, importação ou alteração de dados financeiros.
- Mudanças nos motores de conciliação ou liquidação.

## 10. Fases sugeridas

1. **Auditoria de aderência:** inventariar componentes, navegação, APIs, schema, RLS, RPCs, testes e fluxos existentes.
2. **Contrato funcional:** fechar hierarquia de telas, filtros, estados, permissões e comportamento de importações.
3. **Modelo de dados:** validar entidades existentes e propor mudanças somente se houver lacuna comprovada.
4. **Experiência de navegação:** introduzir a Central e reposicionar as telas existentes sem duplicar funcionalidades.
5. **Gestão de contas e extratos:** consolidar navegação por instituição/conta e histórico de importações.
6. **Conciliação integrada:** conectar a Central à Mesa existente, preservando os contratos e estados do motor.
7. **Homologação:** validar diferentes workspaces, titularidades, formatos, períodos sobrepostos, permissões e auditoria.

Cada fase deve ter PRs e critérios próprios quando envolver mudanças de comportamento ou persistência.

## 11. Critérios de aceite desta organização

- [x] Central de Gestão Bancária está definida como módulo principal.
- [x] Ciclo Mensal está definido como filtro/visão transversal, não como módulo-raiz.
- [x] Instituições, contas e extratos estão conceitualmente separados.
- [x] Bancos e provedores financeiros não tradicionais são contemplados.
- [x] Importações recorrentes e períodos sobrepostos são requisitos explícitos.
- [x] Importação, conciliação, decisão e liquidação permanecem estados/processos distintos.
- [x] A arquitetura define isolamento multi-tenant, autorização por workspace e auditoria como requisitos; a homologação técnica permanece contínua.
- [x] A implementação existente foi parcialmente auditada; lacunas remanescentes permanecem registradas.
- [x] Nenhuma escrita remota ou alteração financeira faz parte desta PR.

## 12. Riscos e decisões em aberto para a auditoria

- Como o schema atual representa instituições, contas, extratos, lotes e movimentações?
- Qual é a chave de identidade/deduplicação disponível por origem e formato?
- Como extratos sobrepostos são tratados hoje?
- Quais componentes e rotas podem ser reorganizados sem quebrar deep links e permissões?
- Quais estados persistidos são fonte de verdade para importação, conciliação, decisão e liquidação?
- Como separar e sinalizar contas PF e PJ sem inferir titularidade apenas pelo nome?
- Quais indicadores agregados podem ser calculados sem introduzir leituras caras ou inconsistentes?

---

**Princípio de implementação:** organizar a experiência sem deslocar a responsabilidade dos motores existentes. A Central é a camada de gestão e navegação; os serviços financeiros continuam independentes, auditáveis e reutilizáveis.
