# RSBUILD OS — Torre de Controle Executiva V1

## Objetivo
Transformar a Torre de Controle em um centro de comando para diretorias. A interface deve priorizar leitura executiva, contexto, exceções e decisões; não deve parecer uma coleção de módulos empilhados.

## Princípios editoriais
1. Hierarquia antes de densidade: uma mensagem principal por seção.
2. Números com contexto: período, unidade, origem e atualização sempre visíveis.
3. Exceções acima de catálogo: riscos e pendências acionáveis aparecem antes de análises secundárias.
4. Evidência rastreável: cada indicador deve permitir identificar a fonte e o critério.
5. Progressão narrativa: estado atual → mudanças → riscos → decisões → detalhe.
6. Responsividade real: desktop em composição editorial; tablet/mobile em fluxo vertical sem cartões comprimidos.

## Arquitetura da página
### A. Cabeçalho executivo
- Nome da organização e contexto do workspace.
- Período selecionado e data/hora da atualização.
- Estado de integridade dos dados (completo, parcial, desatualizado).
- Ações de diretoria discretas: exportar síntese, gerar relatório, abrir auditoria.

### B. Resumo executivo
Quatro a seis indicadores, definidos conforme o domínio:
- Entradas no período.
- Saídas no período.
- Saldo calculado dos extratos.
- Títulos em aberto (quantidade e valor).
- Pendências de conciliação.
- Alertas críticos.
Cada indicador deve mostrar comparação com período anterior apenas quando houver base comparável.

### C. Leitura de cenário
Uma síntese curta com:
- O que melhorou.
- O que piorou.
- O que exige decisão.
- Limitações ou lacunas dos dados.
Não gerar afirmações quando não houver evidência suficiente.

### D. Centro de atenção
Fila priorizada de exceções:
- Divergências de conciliação.
- Títulos vencidos/próximos do vencimento.
- Lançamentos sem classificação ou conta.
- Falhas de importação e documentos incompletos.
Cada item mostra impacto, prioridade, responsável quando conhecido e ação possível.

### E. Análise financeira
- Série temporal de entradas e saídas.
- Saldo e composição por conta bancária, usando `financial_records.account_id`.
- Carteira de títulos em bloco separado, sem misturar títulos e extratos.
- Comparações por período e tendências com amostra suficiente.

### F. Governança e decisões
- Decisões pendentes.
- Responsável e prazo.
- Evidência associada.
- Histórico de decisão e trilha de auditoria.

### G. Exploração detalhada
As áreas de fluxo de caixa, controladoria, conciliação, canhotos e integrações permanecem disponíveis como aprofundamento, sem competir com a visão principal.

## Regras de dados
- Extratos: `financial_records`.
- Contas: `financial_accounts`, vinculadas por `financial_records.account_id`.
- Recebíveis e pagáveis: tabelas de títulos correspondentes.
- Conciliação: entidades e eventos próprios.
- Não somar ou rotular títulos como se fossem movimentações bancárias.
- Exibir período, moeda, sinal, unidade e estado de cobertura.
- Valores indisponíveis devem aparecer como indisponíveis, nunca como zero.

## Critérios de aceite
- Uma diretoria consegue identificar o estado geral e as três prioridades sem percorrer a página inteira.
- A tela distingue extratos, títulos, saldo e conciliação.
- Cada KPI informa fonte, período e regra de cálculo em detalhe acessível.
- Sem dados ou com dados parciais, a tela explica a limitação.
- Layout validado em desktop, tablet e mobile.
- Navegação para módulos existentes preservada; nenhuma regra operacional é removida.

## Fora de escopo desta especificação
- Alteração de políticas financeiras ou regras de conciliação.
- Escrita automática em ERP.
- Recomendações autônomas que executem ações.
