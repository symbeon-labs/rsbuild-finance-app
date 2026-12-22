# Unificação do motor de conciliação — antes/depois, risco e prova QA

Data: 2026-12-22. Base: `origin/main` 4161972. Régua da mesa congelada.
Operacional intocado nesta etapa: nenhuma baixa real, nenhum dado promovido.
Promoção só após validação e segurança em QA (decisão do JX).

## Fachada única

`lib/reconciliation-rule.ts` é a única definição de: janela (14 dias),
tolerância do aproximado (5%, piso R$ 5), exato (mesmo centavo), natureza
agregada, contadores ready (conferir × baixar) e memória da baixa.
Consumidores: mesa/Central (`suggestionSummary`), documental
(`matchTitlesWithRecords`), banco↔título (`suggestBankTitleMatches`, rota
`bank-suggestions`), bidirecional da Rubi (`matchFinancialTitlesWithRecords`),
candidatos Omie, motor legado `matchRecords` e a rota confirm.

## Antes → depois (mesma sonda, casos QA)

| Caso | Antes | Depois |
| --- | --- | --- |
| Resumo SafraPay R$ 1.000 = título aberto (mesa) | fora (já filtrava) | fora |
| Resumo SafraPay via `buildTitleCandidates` direto | 1 candidato | 0 |
| Resumo SafraPay via `matchTitlesWithRecords` | `documental` + `pronto_para_baixa` (P0) | `nao_identificado` |
| Resumo SafraPay via `suggestBankTitleMatches` | `exact` (P0) | nenhuma sugestão |
| Resumo SafraPay via motor da Rubi | `matched` (P0) | `no_match`, sem candidatos |
| Resumo SafraPay via candidatos Omie / legado | 1 candidato / casava | 0 / não casa |
| Tarifa PIX QR R$ 1,50 = título a pagar | `exact` no banco↔título (P0) | nenhuma sugestão |
| Boleto DDA (lote) no provável opt-in | `probable` (P0) | nenhuma sugestão; boleto comum segue provável |
| Documental com juros (NF-4581, +R$ 50) | `pronto_para_baixa` | `divergente` (identifica, não baixa) |
| Exato liquidado R$ 488,46 no contador | `readyCount=1` como "pronto p/ baixar" | `conferenceCount=1`, `settleCount=0` |
| Exato aberto | misturado no mesmo contador | `settleCount` separado |
| Parcial (R$ 100 × título R$ 103; banco R$ 40 × R$ 100) | sugestão aproximada/parcial | igual, nunca ready, saldo preservado |
| Janela banco↔título exato / Omie / Rubi | 7 / 5 / 5 dias (divergia da mesa) | 14 dias (régua da mesa) |
| Memória na baixa | UI enviava `justification`, rota ignorava | persiste via `p_observation`, obrigatória (≥10) |

Mudanças de comportamento intencionais além do P0: janela dos motores
secundários alinhada à mesa (mais sugestões entre 6–14 dias, sempre com
confirmação humana) e exato sem tolerância de 1 centavo escondida.
Agrupado (vários movimentos → 1 título) mantém sub-janela de 7 dias,
documentada na fachada.

## Relatório de segurança / risco

- **P0 fechado em profundidade**: agregado é barrado em cada motor, no
  contador, em `getReadyToSettleMatches`/`canUseTransactionalBankAllocation`
  e no servidor (rota confirm lê os movimentos e responde
  `aggregate_movement_not_settleable` antes do RPC). API direta não contorna.
- **Nenhuma baixa automática nova**: sugestão continua exigindo confirmação;
  `automaticSettlement:false` intacto; RPC transacional e idempotência intactos.
- **Justification obrigatória** na rota confirm: chamadores sem memória
  recebem `justification_required` (422) em vez de baixar sem rastro.
  A UI já enviava; agora envia a memória real do motor (`matchMemory`).
- **Risco residual — classificação por descrição**: natureza agregada depende
  dos padrões de `movement-nature`. Descrição nova de resumo/tarifa fora dos
  padrões ainda pode casar; mitigação é a conferência humana e a trilha de
  agregados. Nenhum padrão foi afrouxado nesta mudança.
- **Risco residual — janela maior nos motores secundários**: pode aumentar
  sugestões exatas da Rubi/rota entre 8–14 dias. É a régua já homologada na
  mesa, mas precisa da prova em QA abaixo antes de qualquer promoção.
- Sem migration, sem mudança de schema, sem escrita em Omie, sem dado real
  tocado. Reversão é revert do PR.

## Prova QA exigida antes de promover (não executada aqui)

1. Mundo do Sabor QA: importar extrato com resumo SafraPay + tarifas e
   confirmar 0 prontos/sugestões título a título; trilha de agregados intacta.
2. Exato liquidado: contador "conferir" sobe, "baixar" não; modal confirma
   sem nova baixa.
3. Exato aberto: baixa em QA persiste com a memória visível na observação.
4. Parcial: baixa parcial preserva saldo; documental com juros não entra
   no lote de prontos.
5. Central × mesa: mesmos números de conferir/baixar na mesma organização.
6. Só então promover a implementação (nunca dados) ao operacional.

## Lacunas restantes

- N:1 na UI (um movimento agregado → vários títulos / um título → vários
  movimentos na mesa) continua sem fluxo próprio; agrupado existe só como
  sugestão banco↔título. Resumo SafraPay segue na trilha de agregados.
- Config por organização ainda local (localStorage), não persistida na
  governança.
- `matchTitlesWithRecords` documental fora da janela identifica como
  divergente; não há fila própria de "documental antigo".
