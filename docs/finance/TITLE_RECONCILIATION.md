# Reconciliação de títulos na ingestão

## Endpoint de prévia
`POST /api/titles/reconcile?organizationId=<uuid>`

Recebe títulos normalizados em centavos (`amountMinor`) e consulta os ledgers da organização sob o contexto autenticado. A rota não grava, atualiza, baixa ou exclui títulos.

## Estados
- `exact`: documento, contraparte, vencimento e valor coincidem.
- `divergent`: documento e contraparte coincidem, mas vencimento e/ou valor divergem.
- `probable`: sem documento confiável; contraparte, vencimento e valor coincidem em um único registro.
- `ambiguous`: mais de um candidato satisfaz os critérios.
- `new`: nenhum candidato compatível.
- `duplicate_in_file`: repetição da mesma chave no lote recebido.

Documentos vazios, N/D, ND, S/N e marcadores equivalentes não são identificadores. Pagar e receber são reconciliados em escopos separados.

## Contrato de segurança
- Organização obtida e autorizada por `requireOrgContext`.
- Consulta limitada à organização autenticada e protegida por RLS.
- Endpoint é somente leitura; importação continua sendo uma ação separada e explícita.
- A interface deve permitir revisão de divergências/ambiguidades antes de chamar `POST /api/titles`.

## Limitações desta entrega
A classificação é determinística e não usa similaridade aproximada de nomes. A etapa de revisão visual pode consumir o endpoint e apresentar os resultados ao usuário; nenhuma importação é confirmada automaticamente.
