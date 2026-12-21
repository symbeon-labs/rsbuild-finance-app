# Contrato de identidade e ocorrência de movimentações financeiras

**Status:** proposta normativa para implementação coordenada nas PRs #268 e #273  
**Data:** 20/12/2026  
**Base de referência original:** `main` em `0f2cd10`  
**Reconciliação:** revisão comparativa contra `main` em `16e320e2476ff9da8634e64d3d3e7c3e1755df09`. A implementação deve ser integrada em conjunto com #268, #273 e a extensão de compatibilidade/quarentena da #281; este documento não autoriza promoção isolada de qualquer uma delas.  
**Escopo:** contrato de domínio e critérios de implementação. Não altera runtime, schema ou dados.

## 1. Objetivo

Separar três conceitos que não podem ser representados por uma única chave:

1. **Identidade nativa:** identifica a referência atribuída pelo banco/provedor à movimentação.
2. **Ocorrência financeira:** representa uma ocorrência concreta daquela referência com seus atributos financeiros observados.
3. **Replay do artefato:** representa o reenvio da mesma linha do mesmo arquivo, sem afirmar identidade entre arquivos diferentes.

A chave técnica de deduplicação deve preservar essa distinção e manter compatibilidade com os registros legados.

## 2. Contrato normativo

### 2.1 Identidade nativa

Para OFX com FITID confiável:

`native_identity = organization + account_scope + source_system + FITID`

- `organization` é obrigatório e vem do contexto trusted, nunca do payload confiado do cliente.
- `account_scope` deve priorizar o UUID da conta financeira validada pelo boundary trusted.
- Quando não houver UUID selecionado, o escopo pode usar instituição + agência + conta após canonicalização e validação.
- Nome-placeholder, instituição não identificada ou conta incompleta não podem formar identidade forte.
- O mesmo FITID em organizações, instituições ou contas diferentes não é a mesma identidade.

Para IDs de provedores em CSV, a estratégia só pode ser `provider_id` quando existir contrato explícito da origem que comprove a semântica e estabilidade do campo. Campos genéricos como documento, número ou referência não são promovidos automaticamente.

### 2.2 Fingerprint da ocorrência

A ocorrência usa a identidade nativa e um fingerprint financeiro versionado, inicialmente composto por:

- data da movimentação;
- valor em unidade monetária mínima;
- direção (entrada/saída).

A descrição é evidência complementar, não discriminador obrigatório inicial. Alterações na composição do fingerprint exigem nova versão e testes de compatibilidade.

`occurrence_identity = native_identity + fingerprint_version + financial_fingerprint`

### 2.3 Classificação

| Condição | Classificação | Comportamento |
|---|---|---|
| Mesma identidade nativa e mesmo fingerprint | `exact_replay` | Reutilizar a ocorrência/chave persistida; não inserir duplicata. |
| Mesma identidade nativa e fingerprint diferente | `native_id_reuse_or_correction` | Preservar como ocorrência distinta em quarentena (`identity_review_required=true`, `status='ignorado'`), registrar os dois fingerprints e continuar o restante do lote. |
| Sem identificador nativo confiável | `ambiguous_artifact_replay` | Idempotência somente para a mesma linha do mesmo artefato. |
| Escopo de conta/instituição insuficiente | `identity_unresolved` | Não deduplicar semanticamente; manter resultado explícito para revisão. |
| Mesmo fingerprint em contas ou organizações diferentes | `distinct_scope` | Manter ocorrências independentes. |

**Regra de segurança:** `native_id_reuse_or_correction` não pode ser conciliado, baixado ou liquidado automaticamente até resolução da revisão. A ocorrência é persistida em quarentena com `identity_review_required=true` e `status='ignorado'`; a API deve expor a flag e a evidência da revisão. A importação do restante do lote continua, desde que as demais validações sejam aprovadas.

O sistema não deve inferir automaticamente se o fingerprint diferente representa reutilização legítima do FITID ou correção do mesmo movimento. Essa distinção requer evidência adicional ou decisão humana.

## 3. Compatibilidade legada

A implementação precisa reconhecer chaves persistidas pelas estratégias anteriores.

- Replay exato de OFX legado deve reutilizar a chave antiga quando os dados e o escopo comprovarem a mesma ocorrência.
- FITID reutilizado com fingerprint diferente deve permanecer uma ocorrência distinta, respeitando a semântica da migration `20261214010000_harden_legacy_ofx_fitid.sql`.
- Chaves históricas não devem ser reescritas em massa nesta etapa.
- Registros legados com escopo incompleto devem seguir comportamento fail-closed já homologado; não podem ser tratados como prova de duplicidade nem ignorados silenciosamente.
- A ponte de compatibilidade deve considerar os formatos históricos de `raw_payload`, inclusive registros sem `import_origin.source_type` quando houver outra evidência confiável.
- A ordem de busca deve priorizar replay exato antes de classificar candidatos divergentes.

## 4. Canonicalização e precedência de escopo

Ordem de preferência:

1. UUID de `financial_accounts` validado para a organização pelo boundary trusted.
2. Tupla bancária canônica: código da instituição, agência e conta.
3. Se não houver escopo suficiente, identidade ambígua; nunca usar nome-placeholder como substituto.

Regras:
- Código bancário numérico remove zeros à esquerda sem converter vazio em instituição conhecida.
- Agência e conta removem separadores e normalizam caracteres de forma consistente.
- Não misturar UUID da conta com número da conta na mesma posição da tupla.
- Se uma importação usar UUID e outra usar apenas dados bancários, o boundary deve resolver ambos para o mesmo escopo canônico quando a correspondência for comprovada.
- Se não for possível provar a equivalência, não deduplicar automaticamente.
- A agência ausente não pode ser convertida em string vazia e comparada como se fosse evidência de igualdade quando uma das partes a possui.

## 5. CSV sem identificador confiável

- Hash do arquivo + índice da linha identifica somente replay do mesmo artefato.
- A chave de replay deve incluir a organização e o destino/conta selecionada quando disponível.
- O mesmo arquivo importado para duas contas distintas não pode ser tratado como replay da mesma ocorrência.
- Data, valor e descrição isoladamente não são suficientes para identidade forte.
- A criação futura de identidade semântica exige estudo de falsos positivos por instituição e formato, com corpus real anonimizado e homologação específica.

## 6. Contrato de persistência e banco

- A organização é parte obrigatória de todo escopo de unicidade.
- A conta deve ser validada no boundary trusted e não apenas aceita do payload.
- A chave de ocorrência deve distinguir fingerprint diferente sem descartar silenciosamente o movimento.
- O trigger/RPC deve classificar candidatos de forma determinística e não depender da ordem incidental de leitura.
- A busca por `organization_id + source_record_id` deve ter índice adequado e predicado compatível com os registros realmente pesquisados.
- Locks concorrentes devem serializar a mesma identidade nativa dentro da organização.
- O contrato não autoriza bloquear o lote inteiro por FITID reutilizado; bloqueios reais devem ter resposta acionável e registro da linha afetada.
- Não criar ou aplicar migration remota antes de pgTAP, revisão de timestamp e homologação em banco isolado.

## 7. Critérios de teste obrigatórios

### Identidade e ocorrência
- Mesmo FITID, mesma conta, mesmo fingerprint: replay.
- Mesmo FITID, mesma conta, data diferente: ocorrência distinta em revisão.
- Mesmo FITID, mesma conta, valor diferente: ocorrência distinta em revisão.
- Mesmo FITID, mesma conta, direção diferente: ocorrência distinta em revisão.
- Mesmo FITID em contas diferentes: ocorrências independentes.
- Mesmo FITID em organizações diferentes: isolamento total.

### Canonicalização
- Agência `00800` versus `800`.
- Conta com e sem zeros à esquerda quando a regra bancária permitir.
- Código bancário versus nome da instituição.
- Conta selecionada por UUID versus identificação bancária validada.
- Agência ausente de um lado e presente do outro.
- Instituição não identificada ou nome-placeholder.

### Compatibilidade
- Replay de OFX com chave legada.
- FITID legado reutilizado com fingerprint diferente.
- Registro antigo sem metadado de origem.
- Chave de deduplicação histórica nula.
- Mais de um candidato legado, incluindo replay exato e candidato divergente.
- CSV replay na mesma conta e mesmo arquivo.
- Mesmo CSV em contas diferentes.
- Data impossível retorna HTTP 422, não HTTP 500.

### Operação
- Concorrência entre uploads da mesma identidade.
- Lote com ocorrência para revisão e outras linhas válidas.
- Reexecução após falha parcial.
- Nenhuma baixa, conciliação ou liquidação automática de ocorrência não resolvida.

## 8. Responsabilidades das PRs

### PR #273 — camada de banco
- Implementar ponte legada e classificação de ocorrência conforme este contrato.
- Preservar a semântica atual: fingerprint diferente representa ocorrência distinta.
- Criar índices e pgTAP próprios.
- Corrigir timestamp da migration para depois da última migration remota conhecida.
- Não ativar bloqueio absoluto de FITID reutilizado.

### PR #268 — aplicação e identidade canônica
- Gerar identidade nativa e chave de ocorrência separadamente.
- Resolver UUID da conta pelo boundary trusted.
- Incluir destino no replay ambíguo.
- Impedir instituição-placeholder como escopo forte.
- Converter dados inválidos em resposta 422.
- Preservar compatibilidade com chaves legadas e comportamento do banco.

## 9. Gates de aceite

- [ ] Contrato aprovado por produto/engenharia.
- [ ] #273 implementa a ponte legada sem inversão de semântica.
- [ ] pgTAP cobre todos os cenários de identidade, ocorrência e concorrência.
- [ ] #268 gera chaves compatíveis e trata erros de entrada.
- [ ] Testes unitários e integração aprovados.
- [ ] Reimportação sobreposta homologada no Mundo do Sabor QA.
- [ ] Nenhuma alteração financeira em produção.
- [ ] Evidências de QA registradas antes de merge/promoção.

## 10. Regra final

**Não perder movimentos legítimos para evitar duplicatas. Não criar duplicatas silenciosas para preservar disponibilidade.** Quando a evidência não distinguir replay, reutilização ou correção, classificar explicitamente, preservar o registro e exigir revisão antes de qualquer consequência financeira.
