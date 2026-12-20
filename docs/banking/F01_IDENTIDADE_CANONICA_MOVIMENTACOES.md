# F01 — Contrato de identidade canônica de movimentações

## Status
Implementação da identidade v2 na PR #268. Sem migrations, reescrita de chaves históricas ou reprocessamento de dados. A validação do boundary trusted foi feita por inspeção read-only da função atualmente implantada; os testes de integração de importação em QA permanecem como etapa de homologação operacional.

## Problema resolvido
A chave anterior de CSV sem identificador de origem dependia do hash do arquivo e da posição da linha. Isso impedia reconhecer a mesma movimentação em arquivos diferentes e, ao mesmo tempo, não oferecia uma base segura para deduplicar semanticamente linhas sem ID.

## Princípio
A identidade de uma movimentação representa a evidência estável da transação, não o artefato que a transportou. O hash do arquivo permanece como identidade do artefato/lote e só participa da chave de replay ambíguo, nunca de uma identidade forte de movimentação.

## Hierarquia de evidências implementada
1. **Identificador nativo confiável (OFX/FITID)**, escopado por instituição, agência e conta.
2. **Identificador estável de provedor**, escopado por instituição e conta. O contrato suporta essa estratégia, mas o parser CSV atual não extrai nem promove campos genéricos de documento como ID de transação; CSV sem ID confiável permanece ambíguo.
3. **Identidade semântica composta**: ainda não promovida automaticamente nesta versão. Não há evidência suficiente para garantir unicidade sem falso positivo.
4. **Evidência insuficiente/ambígua**: classificada explicitamente como `ambiguous/artifact_replay`; a chave só torna idempotente o replay do mesmo artefato/linha. Não afirma que linhas equivalentes em arquivos diferentes sejam a mesma transação.

## Contrato implementado

```ts
type TransactionIdentityResult =
  | { status: "strong"; strategy: "native_id" | "provider_id"; identity: string; evidence: string[] }
  | { status: "ambiguous"; strategy: "artifact_replay"; identity: string; reason: string; evidence: string[] };
```

Para identidade forte, a chave é composta por versão, estratégia, instituição, agência, escopo da conta e identificador estável da origem. Data, valor, direção e descrição são atributos mutáveis e ficam fora da chave forte. Correções do banco não devem ser confundidas com replay exato nem descartadas: o classificador SQL complementar compara o fingerprint (data, valor, direção). Divergências de um FITID no mesmo escopo são preservadas em quarentena (`identity_review_required=true`, `status='ignorado'`) com evidência de revisão, sem interromper o restante do lote.

A codificação da tupla usa JSON para evitar colisões por delimitadores contidos em IDs. A aplicação calcula SHA-256 da identidade para manter compatibilidade com o contrato SQL de `deduplication_key` (64 caracteres).

## Regras invariantes
- A unicidade persistida continua escopada pela organização no banco.
- A identidade forte exige instituição e conta; agência integra o escopo quando disponível.
- Identidade de conta não pode ser substituída por nome de banco isolado.
- PF e PJ não são fundidas; a conta selecionada é validada no boundary trusted.
- FITID igual em contas ou instituições diferentes não representa duplicidade.
- Arquivo original e lote continuam registrados mesmo quando todas as linhas são duplicadas.
- A chave de replay usa hash/índice apenas para a mesma linha do mesmo artefato ambíguo; não é identidade canônica e não deduplica entre arquivos.
- Campos genéricos como “documento” ou “número” não são tratados como ID de provedor sem contrato explícito da origem.
- Registros sem ID estável não são colapsados por semelhança de data, valor e descrição.

## Validação do boundary trusted
Inspeção read-only da função implantada `public.commit_financial_import_trusted(uuid,uuid,text,text,bigint,text,jsonb,jsonb,uuid)` confirmou:
- exige execução pelo papel trusted backend e ator verificado;
- valida membership do ator na organização com papel owner/admin/operator;
- rejeita `p_account_id` que não pertença a `p_organization_id`;
- quando há identidade bancária e conta selecionada, compara código bancário, agência e número da conta antes de associar;
- resolve/cria `data_sources`, executa a rotina de importação e associa lote e registros a `data_source_id`/ `account_id` dentro da mesma transação da função;
- a função trusted encapsula a rotina interna; falhas revertem as alterações transacionais. A rota remove o artefato do Storage em erro e registra falha de limpeza.

Não foi necessária alteração do RPC nem migration para F01. A verificação acima é estrutural; a homologação de comportamento com tentativas reais de importação em ambiente QA ainda deve ser executada.

## Matriz de testes
| Cenário | Resultado esperado |
|---|---|
| Mesmo arquivo/linha ambígua importado novamente | Mesma chave de replay |
| Mesmo movimento em arquivos diferentes, mesmo FITID e escopo | Mesma identidade forte |
| Mesmo FITID com mesmo fingerprint | Replay exato e mesma identidade forte |
| Mesmo FITID com data/valor/direção divergentes no mesmo escopo | Ocorrência distinta em quarentena para revisão |
| FITID igual em contas diferentes | Identidades distintas |
| FITID igual em instituições diferentes | Identidades distintas |
| Código bancário com/sem zeros à esquerda | Identidade equivalente |
| CSV sem ID de provedor explicitamente confiável | Ambíguo |
| ID sem instituição ou conta | Ambíguo |
| ID com caracteres separadores | Codificação sem colisão estrutural |
| Conta selecionada de outra organização | RPC rejeita antes da persistência |
| Todas as linhas duplicadas | Lote/artefato continuam registrados |

## Escopo e segurança
- Sem migration nesta PR; depende da migration coordenada da PR #273.
- Sem escrita, limpeza ou reprocessamento de dados financeiros no Supabase.
- Sem alteração de permissões/RLS.
- Compatibilidade preservada com SHA-256 de 64 caracteres.
- Nenhuma chave histórica é reescrita.
- F02 permanece independente desta fundação.
