# Integração Omie — somente leitura

Consulta somente leitura do Omie. A rota resolve a credencial só no cofre `organization_erp_credentials` da organização, inclusive no Mundo do Sabor. Não usa `OMIE_APP_KEY` nem `OMIE_APP_SECRET`. A tela fica em Finanças → Integração Omie no workspace `mundo_sabor` e em qualquer organização com credencial `configured` ou `verified`.

A rota exige sessão, membership e capability `finance`. As credenciais são resolvidas exclusivamente pelo `organization_id` no cofre interno `organization_erp_credentials`; a rota não usa `OMIE_APP_KEY` ou `OMIE_APP_SECRET` globais. Se o registro não existir, estiver desabilitado ou não puder ser descriptografado, a consulta falha fechada e não chama o Omie.

## Cofre de integrações

O RSBUILD já possui armazenamento de credenciais por organização:

- `app_key`: identificador da aplicação Omie, usado para autenticar a chamada.
- `app_secret_encrypted`: segredo cifrado no servidor com AES-256-GCM.
- `app_key_hint`: máscara para exibição; o segredo nunca retorna ao navegador.
- `status`, `last_verified_at`, `last_error` e `updated_by`: estado operacional e trilha de gestão.
- RLS habilitado e acesso direto de `anon` e `authenticated` revogado; leitura e escrita passam pelas rotas server-side com validação de organização e papel.

A chave de criptografia é `ERP_CREDENTIALS_ENCRYPTION_KEY`, segredo server-side na Vercel. Trocar essa chave invalida as credenciais já cifradas; elas precisam ser recadastradas. O código legado aceita `SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY` como fallback; para produção, manter uma chave dedicada e estável evita acoplar a criptografia à rotação das chaves do Supabase. Nunca expor essa chave em variáveis `NEXT_PUBLIC_*`.

As credenciais são configuradas em Governança & Identidade → Integrações ERP, por Owner/Admin da organização. A aplicação não precisa cadastrar uma variável Vercel para cada cliente. Cada workspace mantém seu vínculo e suas credenciais cifradas, quando o modelo de autorização do provedor exigir credenciais próprias. Se a Omie operar com uma aplicação central do integrador, a mesma app key/secret pode ser autorizada pela Omie para mais de uma conta; nesse cenário, o vínculo/consentimento e o identificador da conta continuam sendo específicos do workspace. Não presumir que cada cliente necessariamente recebe um par de chaves diferente.

## O que a tela mostra

- Status da conexão: empresa, CNPJ, latência e horário da checagem (`ListarEmpresas`).
- Contas correntes ativas e inativas, com banco e código (`ListarContasCorrentes`).
- Cruzamento somente visual com `financial_accounts` da organização: casadas, só no Omie e só no RSBUILD. O par usa código do banco e número da conta, ignorando zeros à esquerda.
- Resumo e lista de títulos a pagar e a receber de um mês. O padrão é novembro de 2026.

## Filtro de período

A documentação oficial de `ListarContasPagar` e `ListarContasReceber` define `filtrar_por_data_de` / `filtrar_por_data_ate` como datas de inclusão ou alteração (`dd/mm/aaaa`), não como vencimento. Com `filtrar_apenas_inclusao` e `filtrar_apenas_alteracao` em `N`, entram lançamentos incluídos ou alterados no mês.

As listas aplicam no máximo 100 registros por página. O cliente pede 100 e para em 25 páginas (2.500 títulos por lado). A rota também encerra a paginação aos 45 segundos, abaixo do `maxDuration` de 60, e devolve o resumo do que já leu. Se o Omie pedir uma espera de limite maior que 4 segundos, a rota responde o limite em vez de dormir até ser cortada pela plataforma. O total informado pelo Omie continua visível quando a leitura é interrompida. Um lado que não chegou a ser lido aparece como não consultado, sem total zero.

## Allowlist

O cliente recusa qualquer chamada que não esteja na lista, antes do `fetch`:

- `geral/empresas` · `ListarEmpresas`
- `geral/contacorrente` · `ListarContasCorrentes`
- `financas/contareceber` · `ListarContasReceber`
- `financas/contapagar` · `ListarContasPagar`
- `financas/contareceber` · `ListarResumo` (leitura legada; não é chamada por esta tela)

A lista é fechada. Verbos de inclusão, alteração, exclusão, upsert, lançamento, baixa e cancelamento são recusados, e um `Listar` ou `Consultar` que não esteja na lista também é recusado.

## Smoke test local

O smoke test isolado ainda aceita `OMIE_APP_KEY` e `OMIE_APP_SECRET` no ambiente local e imprime apenas contagens e somas. Isso não altera o caminho de credenciais da rota de produção.

```bash
OMIE_APP_KEY=... OMIE_APP_SECRET=... npm run omie:smoke
```

Mês opcional:

```bash
OMIE_SMOKE_YEAR=2026 OMIE_SMOKE_MONTH=11 npm run omie:smoke
```
