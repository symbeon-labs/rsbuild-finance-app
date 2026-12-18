# URO v1 — Shadow Mode

## Objetivo

Introduzir um núcleo determinístico de consolidação de observações dos motores de conciliação, sem IA e sem qualquer efeito financeiro.

## Escopo desta entrega

- Contrato normalizado de observações por motor.
- Consolidação por título/assunto, preservando conjuntos de movimentos (inclusive agrupamentos) e detectando disputas entre candidatos.
- Detecção de incompatibilidade de organização, direção e valor.
- Estados AGREEMENT, PARTIAL_AGREEMENT, AMBIGUOUS, CONFLICT, INSUFFICIENT_EVIDENCE e REJECTED.
- Métricas de execução.
- Garantia explícita de que nenhuma decisão autoriza liquidação.

## Fora do escopo

- Invocar os três motores existentes diretamente.
- Persistir execuções ou decisões no banco.
- Reservar movimentos ou títulos.
- Criar, confirmar ou estornar baixas.
- Alterar ledger, APIs, RLS, migrations ou integrações Omie.
- Uso de LLM, embeddings ou JEV.

## Limite importante

Esta PR entrega o núcleo de consolidação e seu contrato de entrada. Os adaptadores que traduzem as saídas reais dos motores A/B/C para `UroEngineObservation`, a execução sobre o lote de novembro e a persistência auditável serão etapas subsequentes. Portanto, o URO ainda não deve ser considerado operacional nem homologado após esta PR isoladamente.

## Regras de decisão

- Não somar scores incompatíveis nem escolher o maior score.
- AGREEMENT exige pelo menos dois motores distintos apoiando o mesmo par, sem divergência.
- Uma única confirmação produz PARTIAL_AGREEMENT.
- Divergência de valor/direção ou conflito explícito produz CONFLICT.
- Revisão explícita ou mistura de match e no-match produz AMBIGUOUS.
- Evidência ausente ou inválida em qualquer observação de correspondência impede acordo e produz INSUFFICIENT_EVIDENCE.
- Observação de outro tenant ou malformada é REJECTED.
- Toda saída mantém `settlementAuthorized: false`.

## Critérios para evolução

1. Adaptadores tipados para os três motores.
2. Testes de contrato e cenários P0.
3. Persistência de runs/evidências em modo append-only, após desenho e revisão de segurança.
4. Shadow run no QA Mundo do Sabor com lote controlado.
5. Comparação auditável entre resultados dos motores e revisão humana.
6. Somente depois, avaliar Decision Layer e eventual settlement controlado.
