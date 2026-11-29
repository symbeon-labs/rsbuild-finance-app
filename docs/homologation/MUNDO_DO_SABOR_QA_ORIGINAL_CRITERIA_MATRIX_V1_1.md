# Mundo do Sabor — Matriz de Homologação dos Critérios Originais

**Projeto:** Mundo do Sabor  
**Ambiente:** Mundo do Sabor QA  
**Classificação de dados:** amostras de dados reais presentes no QA, conforme informação do responsável; controles de autorização, minimização, segregação e anonimização ainda precisam ser comprovados  
**Versão da matriz:** 1.1  
**Data:** 2026-11-29

## 1. Premissas e interpretação

O ambiente QA utiliza amostras de dados reais, não dados sintéticos, conforme informação do responsável. A classificação não deve ser confundida com prova de que os dados estão anonimizados ou de que o ambiente está isolado da operação. A migration histórica `20261116230315_sandbox_validation_foundation.sql` descreve a fundação dos checks como `synthetic-only`; isso se refere à implementação original do catálogo/harness e está em divergência com a classificação atual do conjunto de dados do QA. Essa divergência documental precisa ser reconciliada sem presumir que o conteúdo atualmente presente no ambiente seja sintético.

A existência de amostras reais não transforma resultados do harness local em testes integrados. Os resultados abaixo preservam a avaliação técnica já realizada: testes automatizados disponíveis são unitários/em memória, e não demonstram execução end-to-end no banco/API/UI do Mundo do Sabor QA.

## 2. Matriz dos quatro critérios originais

Os textos de aceitação abaixo devem permanecer inalterados em relação ao catálogo original.

| Caso | Título original | Critério original | Teste atualmente disponível | Evidência comprovada | Situação |
|---|---|---|---|---|---|
| A1.4-OFX-PARSER | Parser e normalizador OFX | Extrai lançamentos com datas, FITID e valores exatos. | Parser OFX exercitado com fixture artificial no harness local | Verificação local de quantidade, FITID, valores, direções, instituição e erros de parsing; sem prova de importação integrada com amostra real | PARCIAL |
| A1.5-MATCHING-V1 | Motor de correspondência v1 | Associa títulos e extratos sem perda de lançamentos; respeita direção, valor e tolerância de data. | matchRecords() exercitado com arrays artificiais em memória | Correspondências e itens sem par contabilizados no harness; sem prova de associação com títulos/extratos persistidos no QA | PARCIAL |
| A1.6-RECONCILIATION-SUMMARY | Resumo de conciliação | Totais conferem com o extrato; nenhum lançamento se perde entre importação e visualização. | Cálculo de totais sobre arrays artificiais em memória | Totais e contagem conferidos no harness; sem prova de consistência entre arquivo real, banco, API e interface | PARCIAL |
| A1.7-AUDIT-MANUAL | Auditoria de ações manuais | Histórico identifica autor, horário e justificativa; desconciliação retorna o item ao estado pendente. | Harness retorna bloqueado para auditoria integrada | Não há evidência apresentada de trilha persistida de conciliação manual, consulta de histórico e desconciliação end-to-end | BLOQUEADO |

## 3. Plano de comprovação por caso

### A1.4 — Parser e normalizador OFX

Executar o fluxo real de importação no Mundo do Sabor QA com uma amostra real autorizada e controlada. Comparar o arquivo de entrada com a resposta da API e os registros persistidos, verificando datas, FITID, valores, quantidade de lançamentos e ausência de perda/duplicidade. Guardar hash e referência restrita do arquivo; evidências compartilhadas devem ser sanitizadas.

### A1.5 — Motor de correspondência v1

Executar o motor real contra títulos e lançamentos persistidos no tenant QA autorizado. Cobrir correspondências positivas, direção incompatível, valores divergentes, limites de tolerância de data e itens sem par. Demonstrar que todos os itens permanecem contabilizados e que a execução não alterou dados operacionais.

### A1.6 — Resumo de conciliação

Comparar totais e contagens em quatro pontos: amostra de extrato autorizada, registros importados no banco QA, resposta da API e visualização na interface. Documentar a regra de arredondamento e qualquer diferença explicada. Demonstrar que nenhum lançamento desaparece entre as etapas.

### A1.7 — Auditoria de ações manuais

Em cópia/tenant QA isolado, executar correspondência manual com justificativa, consultar a trilha persistida e verificar autor e timestamp. Em seguida, desfazer a correspondência e provar que o item retorna ao estado pendente, mantendo o histórico da ação. Não executar essa sequência em registros da operação corrente.

## 4. Regras de decisão

- **APROVADO:** todos os elementos obrigatórios do critério original foram executados no fluxo correspondente e sustentados por evidências verificáveis.
- **REPROVADO:** pelo menos um elemento obrigatório falhou em execução válida.
- **BLOQUEADO:** execução impedida por dependência, autorização, acesso ou ambiente ausente.
- **INCONCLUSIVO:** houve execução, mas a evidência não permite decidir.
- **PARCIAL:** existem verificações de componente, mas o critério completo ainda não foi comprovado. PARCIAL não é aprovação.

A aprovação deve estar vinculada ao commit SHA, versão do critério, ambiente, versão do dataset (sem expor conteúdo), execução e conjunto de evidências.

## 5. Metadados obrigatórios da execução com amostra real

- data_classification = REAL_CONTROLLED_SAMPLE;
- dataset_ref e input_sha256;
- origem e autorização referenciadas em registro de acesso restrito;
- ambiente/tenant e confirmação de isolamento;
- commit SHA e versão do executor;
- actor, timestamp, duração e correlation ID;
- operações executadas e resultado por check;
- referências a logs/artefatos sanitizados;
- declaração de não alteração da operação corrente.

## 6. Limitações e pendências

A classificação como amostra real foi informada pelo responsável do projeto. Ainda não há, nesta matriz, evidência documental da origem, autorização, composição, anonimização/mascaramento, retenção ou descarte dessas amostras.

Também não foi demonstrada a execução end-to-end dos quatro casos sobre essas amostras. Portanto, os status PARCIAL/PARCIAL/PARCIAL/BLOQUEADO permanecem inalterados até novas execuções.
