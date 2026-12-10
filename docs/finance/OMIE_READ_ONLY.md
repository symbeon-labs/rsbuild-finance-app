# Integração Omie — somente leitura

Consulta de demonstração da conta de produção do Mundo do Sabor. A tela fica em Finanças → Integração Omie, apenas no workspace `mundo_sabor` (e no alias `mundo-do-sabor`). Outros tenants não disparam a API.

Nada é gravado no Omie nem no RSBUILD. Não há migration nem alteração de configuração na Vercel ou no Supabase.

## Variáveis

Configurar no servidor (Vercel), sem commitar valores:

| Variável | Uso |
|---|---|
| `OMIE_APP_KEY` | Chave da aplicação Omie |
| `OMIE_APP_SECRET` | Segredo da aplicação Omie |

As duas precisam existir juntas. A tela mostra um estado explícito quando faltam. Esta consulta não usa credenciais gravadas em `organization_erp_credentials`.

## O que a tela mostra

- Status da conexão: empresa, CNPJ, latência e horário da checagem (`ListarEmpresas`).
- Contas correntes ativas e inativas, com banco e código (`ListarContasCorrentes`).
- Cruzamento somente visual com `financial_accounts` da organização: casadas, só no Omie e só no RSBUILD. O par usa código do banco e número da conta, ignorando zeros à esquerda.
- Resumo e lista de títulos a pagar e a receber de um mês. O padrão é novembro de 2026.

## Filtro de período

A documentação oficial de `ListarContasPagar` e `ListarContasReceber` define `filtrar_por_data_de` / `filtrar_por_data_ate` como datas de inclusão ou alteração (`dd/mm/aaaa`), não como vencimento. Com `filtrar_apenas_inclusao` e `filtrar_apenas_alteracao` em `N`, entram lançamentos incluídos ou alterados no mês.

`ListarContasPagar` e `ListarContasReceber` aplicam no máximo 100 registros por página. O cliente pede 100 e para em 25 páginas (2.500 títulos por lado). A rota também encerra a paginação aos 45 segundos, abaixo do `maxDuration` de 60, e devolve o resumo do que já leu. Se o Omie pedir uma espera de limite maior que 4 segundos, a rota responde o limite em vez de dormir até ser cortada pela plataforma. O total informado pelo Omie continua visível quando a leitura é interrompida. Ao trocar o mês, os números anteriores saem da tela até a nova consulta terminar. Um lado que não chegou a ser lido aparece como não consultado, sem total zero. Se a lista de contas correntes parar no meio, o cruzamento avisa que usa só as contas já lidas.

## Allowlist

O cliente recusa qualquer chamada que não esteja na lista, antes do `fetch`:

- `geral/empresas` · `ListarEmpresas`
- `geral/contacorrente` · `ListarContasCorrentes`
- `financas/contareceber` · `ListarContasReceber`
- `financas/contapagar` · `ListarContasPagar`
- `financas/contareceber` · `ListarResumo` (leitura já usada pelo fluxo de QA; não é chamada por esta tela)

A lista é fechada. Verbos de inclusão, alteração, exclusão, upsert, lançamento, baixa e cancelamento são recusados, e um `Listar` ou `Consultar` que não esteja na lista também é recusado.

Erro de consumo redundante ou limite da API espera e tenta de novo. O segredo não entra em mensagem de erro.

## Smoke test

Uma página de cada lista. A saída tem contagens e somas, sem credenciais, razão social, CNPJ ou número de conta.

```bash
OMIE_APP_KEY=... OMIE_APP_SECRET=... npm run omie:smoke
```

Mês opcional:

```bash
OMIE_SMOKE_YEAR=2026 OMIE_SMOKE_MONTH=11 npm run omie:smoke
```

## Proposta não implementada

Se no futuro for preciso evitar repetir a consulta durante a demonstração, um cache de leitura com TTL curto (sem gravar títulos) pode ser avaliado. Não foi feito neste passo: a tela sempre lê na hora e descarta a resposta ao fim do pedido.
