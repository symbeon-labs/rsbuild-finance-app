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

## Shadow run QA — 2026-12-22 (Mundo do Sabor QA, somente leitura)

Primeira execução sobre lote real, via `scripts/uro-shadow.ts` sobre exportação
somente leitura do tenant `mundo_sabor_qa` (lote fora do repositório; só
métricas agregadas aqui). Nenhuma escrita, nenhuma baixa,
`settlementAuthorized: false` em todas as decisões.

Lote: 4.085 movimentos pendentes (2026-11-01 a 2026-12-18; 2.575 entradas,
1.510 saídas), 1.697 títulos abertos (1.541 a pagar, 156 a receber),
0 alocações confirmadas, 2 baixas confirmadas (ligadas a movimentos já
conferidos, fora dos pendentes).

| Motor | Resultado no lote |
|---|---|
| A bidirecional | 0 matched, 47 pending_review, 1.650 no_match |
| B banco↔título (mesa) | 0 exact, 18 probable, 12 partial, 0 grouped, 0 ambiguous |
| C banco↔Omie | 0 matched, 4.085 unmatchedBank, 1.697 unmatchedOmie |

Consolidação URO: 7.509 observações, 5.782 decisões — 0 AGREEMENT,
0 PARTIAL_AGREEMENT, 40 AMBIGUOUS, 21 CONFLICT, 5.721 INSUFFICIENT_EVIDENCE,
0 REJECTED.

Leitura: zero acordo não é defeito do consolidador; é o lote. Os exatos reais
deste tenant são contra histórico já liquidado no Omie (fila "Exato ·
conferir"), e os três motores aqui só enxergam títulos abertos contra extrato
passado. Para o URO produzir acordo, o motor B precisa da mesma fila de
conferência contra liquidados, ou o lote precisa de títulos abertos com
extrato do mesmo período. Os 21 CONFLICT são parciais do motor B (MATCH no
adaptador) contra NO_MATCH de A/C; os 40 AMBIGUOUS são prováveis/revisões sem
segundo motor apoiando.

## Régua única de availableMinor (mesa × Rubi × baixa)

Mesa (rota `bank-suggestions`) e Rubi (auditoria governada) duplicavam a
fórmula de `availableMinor`; agora as duas calculam por
`lib/available-minor.ts`, com teste provando contagens idênticas inclusive
com consumo parcial (`tests/available-minor.test.ts`). No lote QA as
contagens mesa × Rubi foram idênticas (1.697 títulos, 4.085 movimentos
disponíveis, 18 prováveis, 12 parciais).

Divergências medidas/registradas, sem mudança de comportamento nesta entrega:

1. **RPC da baixa** (`confirm_bank_title_allocation`): subtrai só a tabela da
   direção e ignora `source_record_id`; a régua mesa/Rubi subtrai alocações +
   baixas com fallback `source_record_id` (conservadora, nunca superestima o
   disponível). No lote QA: 0 movimentos divergentes (sem alocações e baixas
   só em movimentos conferidos). Alinhar a RPC exige migration no caminho do
   dinheiro — decisão separada, com a régua conservadora como alvo.
2. **Escopo da Rubi**: a auditoria é mensal (dezembro veria 666 dos 4.085
   movimentos) e tem teto de 10 páginas × 1.000 com sinalização `truncated`;
   a mesa lê tudo paginado. Divergência de escopo por desenho da ferramenta,
   não de fórmula.
3. **Motor client-side da mesa** (`matchTitlesWithRecords`, segundo passe):
   usa `availableMinor` = valor cheio do movimento, sem subtrair consumo.
   No lote QA o efeito é zero (nenhum pendente parcialmente consumido), mas
   com baixa parcial ele superestima o disponível na tela. Corrigir exige
   levar alocações/baixas ao cliente ou consumir a rota `bank-suggestions`
   (que hoje só tem o POST de confirmação como chamador).

## Critérios para evolução — estado

1. Adaptadores tipados para os três motores. ✅ (entrega anterior)
2. Testes de contrato e cenários P0. ✅ núcleo/adaptadores/régua
3. Persistência append-only de runs/evidências. ⏳ desenho + revisão
4. Shadow run no QA com lote controlado. ✅ 2026-12-22 (acima)
5. Comparação auditável motores × revisão humana. ⏳ depende de 3 e de lote
   com acordos (fila de conferência contra liquidados no motor B)
6. Decision Layer / settlement controlado. ⏳ somente depois
