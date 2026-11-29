# RSBUILD OS — Torre de Controle Executiva V1

## Objetivo
Transformar a Torre de Controle em um centro de comando para diretorias. A interface deve priorizar leitura executiva, contexto, exceções e decisões; não deve parecer uma coleção de módulos empilhados.

## Princípios editoriais
1. Hierarquia antes de densidade: uma mensagem principal por seção.
2. Números com contexto: período, unidade, moeda, origem e atualização sempre visíveis.
3. Exceções acima de catálogo: riscos e pendências acionáveis aparecem antes de análises secundárias.
4. Evidência rastreável: cada indicador deve permitir identificar a fonte e o critério.
5. Progressão narrativa: estado atual → mudanças → riscos → decisões → detalhe.
6. Responsividade real: desktop em composição editorial; tablet/mobile em fluxo vertical sem cartões comprimidos.
7. Honestidade sobre os dados: indisponível, parcial e zero são estados distintos.

## Arquitetura da página

### A. Cabeçalho executivo
- Nome da organização e contexto do workspace.
- Período selecionado e data/hora da última atualização, com fuso horário.
- Estado de integridade dos dados: completo, parcial, desatualizado ou indisponível.
- Ações de diretoria discretas: exportar síntese, gerar relatório e abrir auditoria.
- O escopo da organização ativa deve permanecer visível e não pode ser inferido apenas da navegação.

### B. Resumo executivo
Exibir de quatro a seis indicadores, conforme disponibilidade e relevância:
- Entradas no período.
- Saídas no período.
- Movimentação líquida dos extratos no período.
- Títulos em aberto (quantidade e valor).
- Pendências de conciliação.
- Alertas críticos.

Cada indicador deve apresentar valor, moeda/unidade, período, fonte, horário de atualização e estado de cobertura. Comparações com período anterior só podem aparecer quando os períodos forem equivalentes e comparáveis; caso contrário, omitir a comparação e explicar a limitação.

### C. Leitura de cenário
Síntese curta, baseada apenas em indicadores e evidências disponíveis:
- O que melhorou.
- O que piorou.
- O que exige decisão.
- Limitações ou lacunas dos dados.

Não gerar afirmações causais ou tendências sem evidência suficiente. A interface deve distinguir observação factual, interpretação e recomendação.

### D. Centro de atenção
Fila priorizada de exceções:
- Divergências de conciliação.
- Títulos vencidos ou próximos do vencimento.
- Lançamentos sem classificação ou conta.
- Falhas de importação e documentos incompletos.

Cada item deve mostrar categoria, impacto conhecido, urgência, evidência, origem, responsável e prazo quando esses dados existirem, além da próxima ação possível. Não inventar responsável, prazo, impacto ou ação.

#### Ordenação determinística das prioridades
A ordenação inicial deve ser reproduzível e explicável, não depender de uma LLM:
1. Severidade/impacto financeiro conhecido.
2. Urgência temporal (vencido, prazo próximo, sem prazo).
3. Risco operacional e de integridade dos dados.
4. Antiguidade da ocorrência como critério de desempate.

Os pesos, faixas e desempates devem ser definidos em contrato de domínio antes da implementação. Enquanto não houver dados suficientes para calcular um critério, ele deve ser marcado como desconhecido e não convertido silenciosamente em zero. A interface deve permitir entender por que um item aparece naquela posição.

### E. Análise financeira
- Série temporal de entradas e saídas.
- Movimentação líquida e composição por conta bancária, usando `financial_records.account_id`.
- Carteira de títulos em bloco separado, sem misturar títulos e extratos.
- Comparações por período e tendências somente com amostra suficiente e períodos equivalentes.
- Filtros de período e conta devem ser aplicados consistentemente a todos os componentes relacionados.

### F. Governança e decisões
- Decisões pendentes.
- Responsável e prazo, quando registrados.
- Evidência associada.
- Histórico de decisão e trilha de auditoria.
- Identificação de quem registrou, alterou ou concluiu uma decisão, quando suportada pelo domínio.

### G. Exploração detalhada
As áreas de fluxo de caixa, controladoria, conciliação, canhotos e integrações permanecem disponíveis como aprofundamento, sem competir com a visão principal.

## Contratos semânticos e financeiros

### 1. Domínios de origem
- Extratos/movimentações importadas: `financial_records`.
- Contas bancárias: `financial_accounts`, vinculadas por `financial_records.account_id`.
- Recebíveis e pagáveis: tabelas de títulos correspondentes.
- Conciliação: entidades e eventos próprios do domínio de conciliação.

A implementação deve confirmar nomes de colunas, estados, sinais, moeda e relacionamentos no schema e nos serviços existentes antes de codificar fórmulas. Esta especificação não presume nomes de campos que não foram verificados.

### 2. Definições dos indicadores
As definições abaixo são contratos semânticos candidatos e devem ser confrontadas com as regras já existentes no domínio financeiro antes da implementação:

| Indicador | Definição semântica | Regra obrigatória |
|---|---|---|
| Entradas | Soma dos movimentos de extrato classificados como entrada no período | Definir classificação e sinal canônicos; excluir duplicidades/estornos conforme regra de domínio documentada |
| Saídas | Soma dos movimentos de extrato classificados como saída no período | Exibir como valor positivo de saída ou preservar sinal, mas manter uma convenção única e explícita |
| Movimentação líquida | Entradas menos saídas no período | Não chamar de saldo bancário nem de saldo disponível |
| Títulos em aberto | Quantidade e valor de títulos em estados considerados abertos | Enumerar estados incluídos/excluídos; evitar contar títulos cancelados, baixados ou liquidados |
| Pendências de conciliação | Itens em estados efetivamente pendentes segundo o domínio de conciliação | Distinguir pendente, divergente, candidato e conciliado |
| Alertas críticos | Exceções que ultrapassam critérios determinísticos de severidade | Cada alerta deve ter regra, fonte, severidade e evidência rastreáveis |

**Distinção obrigatória:** movimentação líquida do período não equivale ao saldo bancário disponível. Um saldo bancário só pode ser exibido quando existir fonte e regra confiável para saldo inicial/final ou posição bancária. Não derivar posição de caixa somando indiscriminadamente movimentos de um período.

Antes de implementar, produzir uma matriz de mapeamento contendo: KPI, tabela/campos reais, filtros, estados incluídos, tratamento de sinal, moeda, regra de agregação, limitações e testes de referência. Se a regra ainda não estiver confirmada, o KPI permanece não implementado ou explicitamente indisponível.

### 3. Comparações e períodos
- Comparar somente períodos de mesma duração e semântica (por exemplo, mês completo contra mês completo).
- Períodos parciais devem ser comparados com período parcial equivalente, se houver regra aprovada.
- Exibir datas inicial/final, fuso horário e critério de inclusão de limites.
- Não comparar moedas diferentes sem conversão documentada, fonte cambial, data-base e regra de arredondamento.
- Não apresentar variação percentual quando a base anterior for zero ou indisponível; exibir estado explicativo.

### 4. Valores e ausência de dados
- Zero significa que a consulta válida encontrou valor agregado igual a zero.
- Indisponível significa que a fonte, regra ou consulta não permite determinar o valor.
- Parcial significa que o valor foi calculado sobre cobertura incompleta e deve carregar essa ressalva.
- Erro significa que o cálculo não foi concluído; não reaproveitar silenciosamente um valor antigo como atual.
- Não substituir null, erro ou ausência de registros por zero sem regra explícita.
- Informar moeda, precisão, convenção de sinal e unidade em todos os valores financeiros.

## Integridade, cobertura e atualização

O estado de integridade deve ser calculado por fonte e período, com regras explícitas e observáveis:

- **Completo:** todas as fontes obrigatórias para aquele indicador foram consultadas com sucesso e a cobertura esperada foi atendida.
- **Parcial:** uma ou mais fontes obrigatórias estão ausentes, incompletas ou com registros não classificáveis que afetam o indicador.
- **Desatualizado:** a última atualização ultrapassou a janela de atualização esperada para aquela fonte.
- **Indisponível:** não foi possível obter ou calcular os dados necessários.

A janela de atualização esperada (SLA/freshness) deve ser configurada por fonte e validada com o produto/operação; não assumir um intervalo universal. Registrar `source_updated_at`, `calculated_at`, período consultado, cobertura conhecida e motivo de degradação. O estado geral da página não pode ocultar um estado pior em um KPI específico.

## Segurança, tenant e consistência
- Toda consulta deve derivar o escopo da organização da sessão/autorização validada no servidor, não confiar em identificadores enviados livremente pelo cliente.
- Validar membership e permissão em cada rota de leitura/exportação.
- Aplicar filtros de organização de forma consistente em consultas, agregações e drill-downs.
- Testar tentativas de trocar organization/workspace IDs e acessar dados de outro tenant.
- Não expor dados bancários ou pessoais em logs, URLs, telemetria ou mensagens de erro.
- Manter extratos, títulos e conciliação como domínios distintos; qualquer cruzamento deve ser explícito e rastreável.

## Critérios de aceite
- Uma diretoria consegue identificar o estado geral e as três prioridades sem percorrer a página inteira.
- A tela distingue extratos, títulos, movimentação líquida, saldo bancário (quando disponível) e conciliação.
- Cada KPI informa fonte, período, moeda/unidade, regra de cálculo e cobertura em detalhe acessível.
- Fórmulas são cobertas por testes com fixtures: valores positivos/negativos, estornos, duplicidades, contas sem vínculo, períodos vazios, moedas distintas e estados de títulos/conciliação.
- Zero, parcial, indisponível e erro são apresentados de forma diferente.
- Testes verificam isolamento entre organizações e permissões de leitura/exportação.
- Layout validado em desktop, tablet e mobile.
- Navegação para módulos existentes preservada; nenhuma regra operacional é removida.

## Fora de escopo desta especificação
- Alteração não aprovada de políticas financeiras ou regras de conciliação.
- Escrita automática em ERP.
- Recomendações autônomas que executem ações.
- Tratar movimentação líquida de um período como posição bancária disponível.
