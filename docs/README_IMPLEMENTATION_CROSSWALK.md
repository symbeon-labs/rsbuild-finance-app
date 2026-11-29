# Cruzamento do README com a implementação

**Data da revisão:** 29/11/2026  
**Repositório:** `symbeon-labs/rsbuild-finance-app`  
**Branch de referência do código:** `main`  
**Commit da árvore inspecionada:** `ebf52704751fdc95feae576a1b0e0200bfbaefef`

## Objetivo e limite

Este documento confronta as descrições do README com os arquivos presentes no repositório. É uma verificação estática de código e documentação. Não comprova que uma migration foi aplicada no Supabase remoto, que uma versão está implantada em determinado Preview/produção, nem que um fluxo passou por homologação funcional com usuários.

## 1. Resumo executivo

| Área | O que o código comprova | O que não comprova |
|---|---|---|
| Workspaces | Existem workspaces separados para Torre de Controle e organizações operacionais. | Que todos os workspaces QA e operacionais publicados estejam acessíveis e atualizados. |
| Maturidade por ambiente | O workspace operacional consulta disponibilidade de capacidades para ambiente QA ou produção. | Que a licença/configuração remota esteja correta em cada tenant ou que os fluxos estejam homologados. |
| Finanças | Existem telas, parsers e APIs para movimentações, contas, importação e títulos. | Homologação integral de todos os layouts bancários/ERP e integridade de todos os dados históricos. |
| Reconciliação | Há mesa de conciliação, sugestões, decisões e progresso de correspondência. | Que toda correspondência seja automática, correta ou liberada sem revisão humana. |
| Exportação Omie | Existem fluxos distintos para OFX e CSV de lote de baixas; o CSV de baixa é gerado para importação manual. | Envio direto de baixas ao Omie pelo endpoint CSV. |
| Torre de Controle | Há cockpit, métricas agregadas, projetos e sinais operacionais. | Que o índice experimental do Guardião seja indicador certificado ou homologado. |
| Ícones | Há biblioteca SVG própria e documentada. | Adoção consistente em toda a interface. |
| Gráficos | Há indicadores numéricos, barras de progresso e distribuições visuais pontuais. | Um sistema consolidado de gráficos históricos/temporais no dashboard financeiro. |
| Cadastro de relacionamentos | Há componente, actions e migration versionada. | Aplicação da migration remota e homologação funcional nos ambientes QA/produção. |

## 2. Workspaces, ambientes e capacidades

**Evidência:** `app/workspaces/control-tower-workspace.tsx` e `app/workspaces/operational-workspace.tsx`.

- O repositório implementa uma superfície institucional/holding e uma superfície operacional por organização.
- O workspace operacional deriva o ambiente do sufixo `_qa` no slug e consulta `getWorkspaceCapabilityAvailability(organizationId, environment)`.
- Os módulos são habilitados a partir das capacidades retornadas pelo servidor; preferências locais não são a fonte autoritativa.
- O workspace operacional carrega movimentações, títulos, comprovantes, pedidos e movimentos ERP por endpoints separados.

**Correção documental:** é correto descrever a separação conceitual entre Torre de Controle e workspaces operacionais. Não é correto deduzir, somente do código, que todos os tenants têm os mesmos módulos liberados ou que QA e produção estão igualmente implantados.

## 3. Finanças e visualização de dados

**Evidência:** `app/components/finance/visao-geral-view.tsx`, `app/components/finance/common.tsx`, `app/components/finance/importacoes-view.tsx`, `app/components/finance/baixas-view.tsx`.

- A Visão Geral calcula entradas, saídas, saldo e quantidade de movimentações a partir dos registros e totais recebidos por props.
- A área chamada `chart-panel` atualmente apresenta uma síntese textual de entradas, saídas e saldo; não há gráfico temporal ou série visual nessa tela.
- O bloco “Qualidade dos dados” apresenta contagens de registros, pendências e fontes identificadas.
- A tela de baixas apresenta indicadores numéricos de títulos, itens prontos, divergências, vencidos e futuros, além de filtros por natureza e situação.
- O componente genérico `Metric` renderiza valor, detalhe e um caractere/ícone textual; não impõe uma visualização gráfica.

**Divergência encontrada:** na Visão Geral, os detalhes dos KPIs dizem “Registros importados nesta sessão”, mas o workspace carrega registros financeiros pela API e os mantém no estado da aplicação. O texto pode levar o usuário a entender que os números não representam o conjunto persistido. Recomenda-se substituir por “Registros carregados para o período” ou texto equivalente, desde que reflita a regra de filtro adotada.

**Recomendação de produto:** não adicionar gráficos decorativos. A Visão Geral só deve ganhar série temporal quando houver datas, filtros e granularidade confiáveis. A primeira visualização útil seria fluxo diário/semanal de entradas e saídas, com saldo líquido e comparação de período. Em baixas, usar distribuição por situação e vencimento apenas se os totais forem reconciliados com o conjunto filtrado.

## 4. Reconciliação e baixas

**Evidência:** `app/components/finance/conciliacao-view.tsx`, `app/components/finance/baixas-view.tsx`, `app/api/reconciliation-decisions/route.ts`, `app/api/omie/settlement-csv/route.ts`.

- A mesa de conciliação apresenta indicadores, percentual de correspondência, barras de progresso, tabelas, filtros e área de confirmação manual.
- A tela de baixas separa a natureza dos títulos (a receber/a pagar) e estados como prontos, divergentes, em atraso, a vencer e liquidados.
- A API de decisões sincroniza o status dos registros financeiros conforme as decisões recebidas.
- O endpoint `POST /api/omie/settlement-csv` recebe matches confirmados e gera um CSV. Seu próprio comentário de implementação explicita que não envia dados diretamente ao Omie; o operador importa o arquivo manualmente.

**Correção documental:** manter OFX Omie e CSV de baixa em lote como operações diferentes. Não descrever a geração do CSV como integração transacional de baixa automática no ERP.

## 5. Torre de Controle e indicadores executivos

**Evidência:** `app/components/executive/torre-controle-view.tsx`, `app/components/executive/holding-overview-cockpit.tsx`, `app/api/observability/summary/route.ts`.

- A Torre de Controle possui subáreas executivas e indicadores calculados a partir de movimentações, títulos, comprovantes, pedidos e integrações.
- O código rotula o índice do RS Guardião como “Indicador experimental” e declara que os critérios ainda não estão homologados.
- A tela do cockpit da holding consulta a API de observabilidade e o portfólio de projetos.
- A API de observabilidade retorna contagens e somas agregadas por organização, como títulos pendentes, comprovantes, pedidos, baixas, movimentos ERP, membros, convites e eventos de auditoria.
- O cockpit de projetos exibe indicadores de projetos, sprints, tarefas e dependências, com barras de progresso por projeto.

**Correção documental:** o README deve chamar o índice do Guardião de experimental enquanto os critérios não forem homologados. Métricas agregadas de observabilidade não equivalem a uma visão em tempo real de todos os dados brutos de cada organização.

## 6. Sistema de ícones, emojis e identidade visual

**Evidência:** `app/components/rsbuild-icons/README.md`, `app/components/rsbuild-icons/index.tsx`, `app/components/shell/sidebar.tsx`, `app/components/shell/topbar.tsx`, `app/components/finance/baixas-view.tsx`, `app/components/finance/importacoes-view.tsx`, `app/components/executive/torre-controle-view.tsx`.

- Existe biblioteca própria `RsbuildIcon`, com SVGs originais em grid 24×24, `currentColor` e tons semânticos.
- A documentação da biblioteca proíbe emojis como substitutos de ícones de interface.
- Sidebar, home operacional e partes da Topbar já usam a biblioteca; a Topbar ainda possui SVGs inline.
- Permanecem emojis e símbolos Unicode em ações e indicadores de telas como Baixas, Importações, Torre de Controle e cockpit executivo.
- O package.json não declara biblioteca externa de gráficos; a biblioteca interna de ícones é código do próprio projeto.

**Conclusão:** o README deve documentar a existência da biblioteca, mas não afirmar adoção completa. A própria documentação interna diz que a expansão é gradual. A dívida visual está em telas que ainda usam emojis como ícones funcionais.

## 7. Acessibilidade e responsividade — evidência estática

Há evidências positivas: nomes acessíveis em campos, regiões de tabela com rótulos, estados com `role="status"`/ `role="alert"`, navegação principal identificada e atributos de seleção em filtros.

Há pontos que exigem validação adicional:
- O cadastro de relacionamentos implementa diálogos com `role="dialog"` e `aria-modal`, mas a inspeção estática do componente não mostra gestão explícita de foco, retorno de foco e fechamento por Escape.
- O cadastro usa grades e estilos inline; precisa ser exercitado em larguras móveis reais.
- As tabelas financeiras precisam de teste de teclado, foco, rolagem horizontal e leitura por leitor de tela.
- A presença de atributos ARIA não comprova conformidade WCAG.

Não declarar acessibilidade ou responsividade homologadas sem executar testes de teclado, leitor de tela e viewports reais.

## 8. Cadastro de relacionamentos

**Evidência:** `app/components/relationships/relationships-registry.tsx`, `app/actions/relationships.ts`, `supabase/migrations/20261125090000_cadastro_relacionamentos_v1.sql`.

O código contém listagem, pesquisa, filtro por status, criação/edição e consulta de histórico. A migration define a tabela organizacional, status `active/inactive/archived`, índices e trilha de eventos de criação/alteração.

**Limite:** o código e a migration versionada não demonstram que a migration já foi aplicada no Supabase remoto. A homologação funcional deve ser registrada por ambiente e organização.

## 9. Cobertura estrutural observada

Na árvore de `main` consultada para esta revisão:
- 46 arquivos `route.ts` sob `app/api/`.
- 55 arquivos de componentes sob `app/components/`.
- Biblioteca própria de ícones em `app/components/rsbuild-icons/`.
- Não foi identificada dependência de biblioteca de gráficos no `package.json`.

Essas contagens descrevem a árvore consultada, não o número de funcionalidades homologadas.

## 10. Ajustes documentais derivados do cruzamento

1. Documentar a biblioteca própria de ícones e reconhecer que a adoção visual ainda é parcial.
2. Não apresentar a Visão Geral financeira como gráfico temporal; atualmente ela exibe KPIs e síntese textual.
3. Descrever barras de progresso na conciliação e no portfólio como visualizações existentes, sem chamá-las de analytics avançado.
4. Manter o índice do RS Guardião explicitamente experimental.
5. Esclarecer que o CSV de baixas Omie é gerado para importação manual, sem envio direto pelo endpoint.
6. Manter homologação por ambiente como evidência externa ao código.
7. Corrigir o texto “Registros importados nesta sessão” na Visão Geral, pois pode sugerir um escopo de dados diferente do carregamento persistido feito pelo workspace.

## Referências internas

- [Workspace operacional](../app/workspaces/operational-workspace.tsx)
- [Workspace da Torre de Controle](../app/workspaces/control-tower-workspace.tsx)
- [Visão Geral financeira](../app/components/finance/visao-geral-view.tsx)
- [Conciliação](../app/components/finance/conciliacao-view.tsx)
- [Baixas](../app/components/finance/baixas-view.tsx)
- [Torre de Controle](../app/components/executive/torre-controle-view.tsx)
- [Cockpit da holding](../app/components/executive/holding-overview-cockpit.tsx)
- [Sistema de ícones](../app/components/rsbuild-icons/README.md)
- [Plano de homologação de importação/exportação](qa/IMPORT_EXPORT_HOMOLOGATION_V1.md)
