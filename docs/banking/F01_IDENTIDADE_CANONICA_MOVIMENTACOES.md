# F01 — Contrato de identidade canônica de movimentações

## Status
Proposta técnica para implementação e homologação. Esta entrega não altera dados existentes nem aplica migrations.

## Problema confirmado
A rota `app/api/imports/route.ts` gera a chave de linhas CSV sem identificador de origem como:

`csv:<fileHash>:<index>:<date>|<description>|<amountMinor>|<direction>`

Como o hash e o índice pertencem ao arquivo, a mesma movimentação importada em outro arquivo pode gerar outra chave. A tabela `financial_records` possui índice único por `(organization_id, deduplication_key)`, portanto a qualidade da identidade produzida pela aplicação é determinante para a idempotência.

## Princípio
Uma identidade de movimentação deve representar a evidência da transação, e não o artefato que a transportou. O hash do arquivo permanece como identidade do artefato/lote, nunca como identidade primária da movimentação.

## Hierarquia de evidências

1. **Identificador nativo confiável**: FITID/ID da instituição, com escopo da instituição e da conta.
2. **Identificador estável do provedor**: identificador documentado do exportador, com escopo da fonte e conta.
3. **Identidade semântica composta**: conta resolvida + data + valor em centavos + direção + descrição normalizada + referência complementar estável, quando disponível.
4. **Evidência insuficiente/ambígua**: não deduplicar automaticamente. Preservar a linha como pendente de revisão ou exigir chave de conta/identificador adicional.

## Regras invariantes

- Toda chave persistida é escopada pela organização no banco.
- Identidade de conta não pode ser substituída por nome de banco isolado.
- PF e PJ não são fundidas.
- FITID igual em contas diferentes não representa duplicidade.
- Arquivo original e lote continuam registrados mesmo quando todas as linhas são duplicadas.
- Duplicidade nunca pode apagar a evidência de uma nova importação.
- Não usar posição da linha nem hash do arquivo como parte da identidade canônica de uma movimentação.
- Normalização de descrição deve preservar distinções relevantes; normalizar espaços e caixa não autoriza remover referências, números ou identificadores.
- Registros semanticamente indistinguíveis sem identificador estável não devem ser colapsados automaticamente: falso positivo é tão grave quanto duplicação.

## Contrato sugerido

A camada de domínio deve retornar um resultado explícito, em vez de somente uma string:

```ts
type TransactionIdentity =
  | { status: "strong"; strategy: "native_id"; key: string; evidence: string[] }
  | { status: "strong"; strategy: "provider_id"; key: string; evidence: string[] }
  | { status: "provisional"; strategy: "semantic"; key: string; evidence: string[] }
  | { status: "ambiguous"; strategy: "insufficient_evidence"; reason: string; evidence: string[] };
```

A persistência deve aceitar automaticamente apenas identidades fortes. Identidades semânticas só podem ser promovidas após comprovação de unicidade/escopo no contrato de origem. Casos ambíguos devem seguir fluxo de revisão, sem descarte silencioso.

## Requisitos da próxima implementação

- Extrair a construção da identidade da rota para módulo de domínio testável.
- Versionar a estratégia (`identity:v2`) para não misturar semânticas antigas e novas.
- Manter compatibilidade de leitura com chaves legadas.
- Validar a conta solicitada no backend e a pertença à organização antes da persistência.
- Confirmar no RPC trusted que `account_id`, `data_source_id` e metadados de instituição são gravados de forma atômica.
- Garantir que falhas após upload removam o artefato temporário ou deixem estado de limpeza auditável.
- Não reescrever chaves históricas nem reprocessar movimentações como parte da migração inicial.

## Matriz mínima de homologação

| Cenário | Resultado esperado |
|---|---|
| Mesmo arquivo importado duas vezes | Segundo lote registra duplicatas; nenhuma movimentação duplicada |
| Mesmo movimento em arquivos diferentes, mesmo identificador nativo | Duplicata |
| FITID igual em contas diferentes | Dois registros |
| Mesmo identificador em organizações diferentes | Dois registros isolados por tenant |
| Linhas idênticas sem ID estável e sem evidência adicional | Ambíguo; não descartar automaticamente |
| Duas transações legítimas com mesmo dia/valor/descrição | Preservar ambas quando não houver evidência forte de identidade comum |
| Conta informada pertence a outra organização | Rejeitar antes de persistir |
| Conta PF e PJ distintas | Escopos independentes |
| Arquivo sobrepõe período já importado | Deduplicar apenas transações com identidade comprovável |
| Todas as linhas duplicadas | Preservar lote e artefato de origem |

## Dependências e bloqueios
A implementação do algoritmo deve aguardar a inspeção integral da versão atual da função `commit_financial_import_trusted` e de suas migrations mais recentes. A rota atual envia `p_bank_identity` e `p_account_id`; a migration inicial do boundary trusted não contém esses parâmetros, indicando evolução posterior do contrato que precisa ser identificada antes de alterar o RPC.

## Critérios de aceite
- Nenhuma deduplicação baseada exclusivamente em hash/índice do arquivo.
- Nenhum falso vínculo entre contas ou organizações.
- Casos sem evidência suficiente explicitamente classificados como ambíguos.
- Testes unitários cobrindo todos os cenários da matriz.
- Testes de integração cobrindo unicidade no banco e atomicidade do RPC.
- Nenhuma migration aplicada em QA ou produção sem revisão e autorização específica.
