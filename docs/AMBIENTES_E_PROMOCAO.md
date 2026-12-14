# Ambientes e promoção

**Promoção de QA para operacional não está acontecendo.** Também não existe cópia de regra genérica do Mundo do Sabor para as outras empresas. O que chega a todo mundo é o código publicado no deploy.

## Como QA e operacional se distinguem

São duas linhas em `public.organizations`, no mesmo projeto Supabase e no mesmo deploy da Vercel. Não há coluna `environment` na organização. O ambiente sai do slug:

- `mundo_sabor_qa` é a homologação.
- `mundo_sabor` é o operacional.
- O mesmo vale para `hub_acai_qa` e `hub_acai`.

`resolveOrganizationEnvironment` trata como QA o slug com `_qa` no fim ou no meio (`rsbuild_qa_alpha`). O par deste documento é só o sufixo final `_qa`. Faixa alpha/beta não vira operacional sozinha.

O schema `sandbox` é um terceiro espaço, separado das organizações QA.

A licença guarda `entitled_environments` (`qa`, `sandbox`, `production`) na linha daquela organização. Uma concessão no QA não libera o operacional, porque o `organization_id` é outro.

## O que já se propaga, e o que não

| Camada | Exemplos | O que acontece hoje |
|---|---|---|
| Global | `lib/reconciliation.ts`, `lib/counterparty-detection.ts`, `lib/dre-engine.ts`, `lib/financial-account-aliases.ts`, parsers de importação | Sobe para todas as organizações quando `main` é publicado. Não há promoção por workspace. |
| Template | `capability_catalog`, checklist em `scripts/provision-organization.mjs` | Catálogo único de módulos. Empresa nova não recebe licença, conta nem contraparte de outro cliente. |
| Tenant | licenças, `financial_accounts`, `organization_relationships`, `data_sources`, `erp_export_configs`, cofre Omie, marca | Ficam no `organization_id`. QA e operacional divergem porque ninguém copia um no outro. |

A classificação usada pelo código está em `lib/environment-layers.ts`. `isQaToOperationalPromotionImplemented()` devolve `false`.

Não existe tabela de plano de contas por organização. A DRE padrão é o array em `lib/dre-engine.ts` (`dre-rules-v1`). O que fica por empresa é a classificação já gravada em cada lançamento, e isso não deve ser promovido.

## Fluxo proposto

1. **Genérico para todos.** Regra de conciliação, detecção de contraparte, plano DRE, alias de banco e parser entram no código, passam no QA do Mundo do Sabor e sobem no deploy. Aí valem para o operacional dele e para QA e operacional de qualquer outra empresa, inclusive uma nova.
2. **QA para o operacional do mesmo cliente.** Continua manual e revisado. O candidato é dado de referência: licença do ambiente, identidade de conta, contraparte, mapeamento de exportação, origem de importação. Lançamentos, títulos, documentos, extratos e segredos ficam de fora. Este repositório não executa essa cópia.
3. **Template de empresa nova.** O checklist cria a organização vazia. Não se clona o cadastro do Mundo do Sabor para servir de modelo.

## Diff só de leitura

`scripts/diff-qa-operacional.sql` lista pares, licenças, contas (sem saldo), contrapartes por documento, hash de mapeamento e de `configuration`, status da credencial Omie (sem chave e sem segredo) e presença de marca.

Não contém `INSERT`, `UPDATE`, `DELETE` nem DDL. Rode no SQL editor com um papel autorizado. O resultado mostra documento de contraparte; não cole isso em canal aberto.

Este ambiente de trabalho não tinha `DATABASE_URL` nem chave do Supabase, então o script não foi executado contra produção.

## Hardcodes que ainda separam os workspaces

- A consulta somente leitura do Omie usa só `organization_erp_credentials`, inclusive no `mundo_sabor`. A credencial é cadastrada em Governança & Identidade → Integrações ERP. `ERP_CREDENTIALS_ENCRYPTION_KEY` precisa existir na Vercel. Trocar essa chave invalida as credenciais já cifradas; elas precisam ser recadastradas.
- A tela do operacional do Mundo do Sabor continua visível pelo slug. Outra organização vê a tela quando o cofre dela está `configured` ou `verified`.
- `app/api/qa-evaluations/route.ts` e a policy de `qa_evaluations` listam só `mundo_sabor_qa` e `hub_acai_qa`. O check da tabela ainda exige `workspace_slug = 'mundo_sabor_qa'`.
- `app/api/sandbox/route.ts` filtra o projeto `mundo-do-sabor`.
- Amostras e o guia de avaliação no workspace operacional continuam nos slugs QA já conhecidos.
- Textos e logotipos de holding, Hub Açaí e Mundo do Sabor no menu e na torre.

Esses pontos não foram generalizados aqui para o comportamento atual do Mundo do Sabor operacional permanecer o mesmo.
