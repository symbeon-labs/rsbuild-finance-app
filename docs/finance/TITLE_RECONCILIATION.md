# Reconciliação de títulos na ingestão

## Fluxo de interface
1. O usuário seleciona uma planilha na área de baixas/importação de títulos.
2. O arquivo é apresentado no mapeador de colunas, inclusive quando o parser automático consegue reconhecer o formato.
3. O usuário confirma o mapeamento e solicita a análise.
4. A interface chama `POST /api/titles/reconcile?organizationId=<uuid>` e apresenta o resultado por linha.
5. Apenas linhas classificadas como `new` ficam selecionáveis nesta versão.
6. A persistência só ocorre após a confirmação explícita, pelo endpoint de importação já existente.

## Endpoint de prévia
Recebe títulos normalizados em centavos (`amountMinor`) e consulta os ledgers da organização sob o contexto autenticado. A leitura é paginada por ID e não grava, atualiza, baixa ou exclui títulos.

## Estados
- `exact`: documento, contraparte, vencimento e valor coincidem.
- `divergent`: documento existente aponta para a contraparte ou dados com divergência.
- `probable`: sem documento confiável; contraparte, vencimento e valor coincidem em um único registro.
- `ambiguous`: mais de um candidato satisfaz os critérios.
- `new`: nenhum candidato compatível encontrado.
- `duplicate_in_file`: repetição da mesma chave no lote recebido.

Documentos vazios, N/D, ND, S/N e marcadores equivalentes não são identificadores. Pagar e receber são reconciliados em escopos separados. Registros legados em `receivable_titles` com `category = payable` são tratados como contas a pagar durante a comparação.

## Contrato de segurança
- Organização obtida e autorizada por `requireOrgContext`.
- Consulta limitada à organização autenticada e protegida por RLS.
- Endpoint de reconciliação é somente leitura.
- Importação é uma ação separada e exige confirmação explícita.
- Linhas com correspondência ou incerteza não são importadas automaticamente.

## Limitações
A classificação é determinística e não usa similaridade aproximada de nomes. Nesta versão, os casos divergentes, prováveis e ambíguos são exibidos e bloqueados para importação; não há resolução assistida nem escolha de registro correspondente. A homologação com os arquivos Omie reais e a execução de CI ainda são necessárias antes de produção.
