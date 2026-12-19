# Central de Gestão Bancária — Organização da Frente

**Status:** proposta arquitetural para revisão  
**Escopo desta PR:** organização e definição da frente. Não implementa mudanças de runtime, schema ou dados.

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

Os nomes e agrupamentos acima são a organização-alvo para avaliação. A implementação deve ser confrontada com os componentes, permissões e rotas já existentes antes de qualquer mudança.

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

## 8. Escopo desta frente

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

## 9. Fases sugeridas

1. **Auditoria de aderência:** inventariar componentes, navegação, APIs, schema, RLS, RPCs, testes e fluxos existentes.
2. **Contrato funcional:** fechar hierarquia de telas, filtros, estados, permissões e comportamento de importações.
3. **Modelo de dados:** validar entidades existentes e propor mudanças somente se houver lacuna comprovada.
4. **Experiência de navegação:** introduzir a Central e reposicionar as telas existentes sem duplicar funcionalidades.
5. **Gestão de contas e extratos:** consolidar navegação por instituição/conta e histórico de importações.
6. **Conciliação integrada:** conectar a Central à Mesa existente, preservando os contratos e estados do motor.
7. **Homologação:** validar diferentes workspaces, titularidades, formatos, períodos sobrepostos, permissões e auditoria.

Cada fase deve ter PRs e critérios próprios quando envolver mudanças de comportamento ou persistência.

## 10. Critérios de aceite desta organização

- [ ] Central de Gestão Bancária está definida como módulo principal.
- [ ] Ciclo Mensal está definido como filtro/visão transversal, não como módulo-raiz.
- [ ] Instituições, contas e extratos estão conceitualmente separados.
- [ ] Bancos e provedores financeiros não tradicionais são contemplados.
- [ ] Importações recorrentes e períodos sobrepostos são requisitos explícitos.
- [ ] Importação, conciliação, decisão e liquidação permanecem estados/processos distintos.
- [ ] A arquitetura preserva isolamento multi-tenant, autorização por workspace e auditoria.
- [ ] A implementação existente será auditada antes de migrations ou refatorações.
- [ ] Nenhuma escrita remota ou alteração financeira faz parte desta PR.

## 11. Riscos e decisões em aberto para a auditoria

- Como o schema atual representa instituições, contas, extratos, lotes e movimentações?
- Qual é a chave de identidade/deduplicação disponível por origem e formato?
- Como extratos sobrepostos são tratados hoje?
- Quais componentes e rotas podem ser reorganizados sem quebrar deep links e permissões?
- Quais estados persistidos são fonte de verdade para importação, conciliação, decisão e liquidação?
- Como separar e sinalizar contas PF e PJ sem inferir titularidade apenas pelo nome?
- Quais indicadores agregados podem ser calculados sem introduzir leituras caras ou inconsistentes?

---

**Princípio de implementação:** organizar a experiência sem deslocar a responsabilidade dos motores existentes. A Central é a camada de gestão e navegação; os serviços financeiros continuam independentes, auditáveis e reutilizáveis.
