# CONTRATO DE CONCILIAÇÃO RSBUILD — V1.0

**Sistema:** RSBUILD OS  
**Módulo:** Conciliação  
**Tipo:** Especificação funcional e técnica  
**Versão:** 1.0  
**Data de congelamento:** 18/12/2026  
**Status:** BASELINE CONGELADA — implementação e homologação pendentes  
**Abrangência:** Importações, Conciliação, Financeiro, ERP, Auditoria e Governança.

> **Regra de versionamento:** esta V1.0 é a baseline normativa. Correções editoriais não alteram seu significado. Mudanças de regra, estado, permissão, persistência ou integração exigem nova versão ou adendo formal, com justificativa, impacto e testes. O congelamento não significa que o software esteja integralmente aderente ou homologado.

## 1. Objetivo

Estabelecer uma referência única para reconhecer, relacionar, revisar, confirmar, liquidar e auditar movimentações financeiras no RSBUILD OS. O contrato orienta banco de dados, APIs, motor de correspondência, interfaces, integrações, testes e homologação.

## 2. Princípios fundamentais

1. **Integridade financeira:** nenhuma movimentação é considerada conciliada sem decisão válida e evidência persistida.
2. **Sugestão não é confirmação:** algoritmo ou IA pode sugerir; confirmação depende das regras de autorização e validação.
3. **Rastreabilidade:** preservar origem, organização, registros relacionados, agente/usuário, data, critérios, justificativa, estados anterior/posterior e referência da operação.
4. **Isolamento organizacional:** nenhuma operação pode acessar ou alterar dados de outra organização.
5. **Atomicidade:** decisão, atualização de estado, alocação/liquidação e auditoria devem ocorrer na mesma transação quando fizerem parte da mesma operação.
6. **Preservação da origem:** dados brutos importados são evidências imutáveis; normalizações e decisões são camadas derivadas.
7. **Separação de conceitos:** correspondência, decisão de conciliação, alocação e baixa são conceitos distintos.

## 3. Posicionamento arquitetural

A hierarquia funcional é:

`ENTRADA / IMPORTAÇÃO → CONCILIAÇÃO → FINANCEIRO → GOVERNANÇA`

- **Entrada/Importação:** recebe e preserva OFX, CSV, ERP, APIs bancárias e documentos.
- **Conciliação:** normaliza, reconhece, compara, administra divergências, fila de revisão, decisões, alocações, baixas e reversões.
- **Financeiro:** consolida resultados validados em contas a pagar/receber, fluxo de caixa, DRE e indicadores.
- **Governança/Torre de Controle:** sintetiza evidências e indicadores transversais para decisão gerencial. Não duplica a operação da fila de revisão.

A fila de revisão pertence à Conciliação. O DRE gerencial pertence à consolidação Financeira; a Torre de Controle apresenta a síntese de Governança.

## 4. Entidades e conceitos

| Entidade | Responsabilidade |
|---|---|
| Fonte financeira | Origem do dado importado/integrado |
| Movimentação bancária | Movimento de entrada/saída em conta |
| Documento financeiro/título | Obrigação a pagar ou receber |
| Correspondência | Relação candidata ou validada entre registros |
| Decisão de conciliação | Registro da decisão e sua autoria |
| Alocação | Distribuição de valor entre movimento e título |
| Liquidação/baixa | Efeito financeiro da alocação no saldo do título |
| Revisão | Análise de ambiguidade, divergência ou insuficiência |
| Evento de auditoria | Evidência de ação e transição |

As estruturas existentes — incluindo `financial_records`, `receivable_titles`, `payable_titles`, `settlements`, `payable_payment_allocations` e `reconciliation_decisions` — devem ser reutilizadas quando semanticamente adequadas. Não criar entidades duplicadas sem justificativa.

## 5. Fluxo operacional normativo

1. **Captura:** receber dados de OFX, CSV, ERP, API bancária ou outra fonte homologada, preservando origem e identificadores.
2. **Normalização:** padronizar organização, conta, data, valor em centavos, moeda, direção, descrição original, identificador externo e referência de origem. Campo ausente não pode ser inventado.
3. **Deduplicação:** identificar repetição por identificador externo e/ou impressão digital composta de organização, conta, instituição, data, valor, direção e origem. Reimportação não pode gerar efeito financeiro duplicado.
4. **Reconhecimento:** classificar a natureza provável (pagamento, recebimento, transferência, tarifa, estorno, antecipação ou não identificado). Classificação sugerida deve ser distinguível de classificação confirmada.
5. **Correspondência:** comparar movimento e contrapartida por valor, data, documento, contraparte, conta, direção, identificador externo e descrição. Preservar evidências e critérios.
6. **Revisão:** enviar ambiguidade, divergência e insuficiência de evidência à fila de revisão.
7. **Confirmação:** validar organização, papel, elegibilidade, concorrência, duplicidade, valores e evidências; persistir a decisão com auditoria.
8. **Alocação/liquidação:** aplicar o efeito financeiro por operação transacional, respeitando parcial e agrupada.
9. **Consolidação:** disponibilizar ao Financeiro somente resultados válidos e com estados explícitos. Sugestões e pendências não são liquidações.

## 6. Classificação das correspondências

| Código | Significado | Tratamento |
|---|---|---|
| `EXACT` | Correspondência exata | Elegível à confirmação, nunca confirmação implícita |
| `PROBABLE` | Correspondência provável | Revisão conforme política |
| `DIVERGENT` | Divergência identificada | Revisão obrigatória |
| `AMBIGUOUS` | Múltiplos candidatos plausíveis | Revisão obrigatória |
| `NEW` | Sem correspondência | Pendente de classificação |
| `DUPLICATE_IN_FILE` | Duplicidade na origem | Bloquear efeito duplicado e preservar evidência |

A classificação `EXACT` não equivale a decisão confirmada nem a liquidação.

## 7. Estados e transições

O contrato distingue o ciclo de processamento da movimentação, a classificação da correspondência, a decisão humana e o estado financeiro do título/alocação.

Estados operacionais-alvo:

- `CAPTURED`
- `PERSISTED`
- `MATCHING`
- `PENDING_REVIEW`
- `MATCHED`
- `CONFIRMED`
- `PARTIALLY_SETTLED`
- `SETTLED`
- `REJECTED`
- `CONFLICT`
- `REVERSED`
- `CANCELLED`

Transições permitidas, condicionais e auditadas:

| Estado atual | Próximo estado | Condição |
|---|---|---|
| CAPTURED | PERSISTED | Persistência concluída |
| PERSISTED | MATCHING | Processamento iniciado |
| MATCHING | MATCHED | Candidato identificado |
| MATCHING | PENDING_REVIEW | Evidência insuficiente ou intervenção necessária |
| MATCHING | CONFLICT | Conflito identificado |
| MATCHED | CONFIRMED | Confirmação autorizada e elegível |
| MATCHED | PENDING_REVIEW | Necessidade de revisão |
| PENDING_REVIEW | CONFIRMED | Revisão aprovada por alçada válida |
| PENDING_REVIEW | REJECTED | Correspondência rejeitada |
| CONFIRMED | PARTIALLY_SETTLED | Alocação parcial registrada |
| CONFIRMED | SETTLED | Alocação integral registrada |
| PARTIALLY_SETTLED | SETTLED | Saldo integralmente alocado |
| CONFIRMED ou SETTLED | REVERSED | Reversão autorizada e transacional |

Estados-alvo são semânticos; não exigem que o banco replique literalmente esses nomes. Deve existir mapeamento explícito e sem perda para os estados persistidos atuais. Transições não previstas devem ser bloqueadas.

## 8. Regras de correspondência

O motor deverá comparar, no mínimo:

- organização e conta;
- direção (entrada/saída);
- valor em centavos e moeda;
- data da movimentação e vencimento/liquidação;
- documento/número de referência;
- contraparte e documento da contraparte;
- identificador externo;
- descrição original.

Valor e data isoladamente não constituem evidência suficiente para associar um título a um movimento. Correspondência documental ou evidência de contraparte deve ser preservada. Empates e múltiplos candidatos exigem revisão.

## 9. Liquidação e alocação

### 9.1 Integral
Uma alocação integral pode liquidar o título após confirmação autorizada e validação transacional.

### 9.2 Parcial
Um título pode receber várias alocações. Exemplo: título de R$ 1.000,00 liquidado em R$ 400,00 + R$ 300,00 + R$ 300,00. O saldo e o estado devem ser derivados das alocações ativas.

### 9.3 Agrupada
Uma movimentação pode ser distribuída entre vários títulos. Exemplo: movimento de R$ 1.500,00 alocado a três títulos de R$ 500,00, R$ 600,00 e R$ 400,00.

### 9.4 Invariantes
- Alocação não pode exceder o saldo disponível do movimento.
- Baixa não pode exceder o saldo aberto do título.
- Não pode haver liquidação duplicada.
- Toda alocação referencia movimento e título quando bancária; baixa manual deve ter origem explicitamente marcada.
- Toda liquidação referencia decisão/operação de origem.
- Saldos não podem ficar negativos por concorrência ou repetição.
- Valores monetários são tratados em unidades inteiras mínimas (centavos).
- Política de arredondamento/tolerância deve ser explícita e testada.

## 10. Estorno e reversão

Estorno é operação própria, nunca exclusão ou sobrescrita. Deve validar alçada, justificativa e estado; preservar a operação original; criar referência de reversão; recalcular saldos e estados; reavaliar cobertura do movimento; e registrar auditoria. Operações já exportadas ao ERP não podem ser revertidas localmente sem fluxo compensatório homologado no ERP.

## 11. Fila de revisão

A fila pertence à Conciliação e deve apresentar movimento, organização, conta, data, valor, descrição original, candidatos, evidências, divergências, motivo, alçada necessária, responsável, tempo de permanência e histórico.

Deve permitir comparar registros, aceitar/rejeitar candidato, registrar justificativa, solicitar nova análise e priorizar por valor, antiguidade, risco e impacto. A Torre de Controle pode exibir indicadores agregados, mas não duplicar a fila operacional.

## 12. Motor determinístico, heurístico e IA

- **Determinístico:** regras explícitas de valor, direção, data, documento, conta, identificador e elegibilidade.
- **Heurístico:** normalização textual, tokens de contraparte e padrões históricos.
- **IA:** pode enriquecer reconhecimento e sugestão, sem ser autoridade de liquidação.
- **Orquestração:** consolida resultados, explicita conflito/ambiguidade/insuficiência e não escreve no ledger em modo de observação.

A confirmação financeira permanece protegida por autorização explícita, validação backend e persistência transacional.

## 13. Segurança e autorização

- Toda rota valida contexto organizacional, membership, papel e capability.
- Operações de escrita verificam organização dos dois lados da relação.
- A identidade do ator vem da sessão autenticada validada no servidor, nunca de campo confiado do cliente.
- Funções privilegiadas têm privilégio mínimo, `search_path` seguro e execução restrita.
- O navegador não chama RPC privilegiada diretamente.
- Controle de concorrência usa locks/constraints dentro da transação.
- Falha de persistência ou auditoria implica rollback e resposta de erro; nunca sucesso falso.
- A alçada para divergência pode ser mais restritiva que a alçada de correspondência exata e deve ser aplicada no servidor e no banco.

## 14. APIs e persistência

Separar responsabilidades de importação, processamento, sugestão, revisão, decisão, alocação, liquidação, reversão, consulta e auditoria. APIs devem possuir schemas de entrada/saída versionados.

Confirmação, alocação, liquidação e reversão devem ser transacionais. Operações críticas devem ser idempotentes. Repetição não pode criar decisão, alocação, baixa ou evento financeiro duplicado. Concorrência deve ser resolvida no banco. Integridade referencial deve preservar histórico e origem.

## 15. Auditoria

Registrar importação, deduplicação, sugestão, revisão, alteração de candidato, decisão, confirmação, alocação, liquidação parcial/integral, reversão, falha e tentativa não autorizada.

Cada evento deve conter organização, tipo, entidade/ID, ator, data/hora, estado anterior/posterior, justificativa quando aplicável, referência de operação e metadados minimizados. Deve ser possível reconstruir a sequência decisória sem expor segredos ou dados pessoais desnecessários.

## 16. Integrações bancárias e ERP

Importação de arquivo ou sincronização ERP não equivale a conciliação. Preservar IDs externos, origem, data de extração e identidade canônica. IDs de bancos, Omie e títulos não são intercambiáveis sem resolução explícita. Falha de integração não pode corromper dados persistidos. A exportação e o retorno do ERP devem ser rastreáveis e reconciliáveis.

## 17. Responsabilidade por módulo

| Módulo | Responsabilidade |
|---|---|
| Importação/Data Intake | Receber e preservar origem |
| Conciliação | Reconhecer, relacionar, revisar, decidir, alocar e reverter |
| Financeiro | Consolidar resultados validados, fluxo de caixa e DRE |
| Logística | Disponibilizar evidências/documentos operacionais pertinentes |
| Governança/Torre de Controle | Sintetizar indicadores e riscos transversais |
| Auditoria | Preservar trilha e evidências |

Não deve existir motor paralelo de conciliação no Financeiro que contrarie este contrato.

## 18. Indicadores

A Torre de Controle deve distinguir claramente:
- total capturado/importado;
- total persistido;
- total sugerido;
- total confirmado;
- total alocado/liquidado;
- parcial;
- pendente/revisão;
- divergente/conflitante;
- estornado;
- tempo médio de resolução;
- percentual de correspondência automática;
- percentual de intervenção humana;
- exposição financeira pendente.

Sugestões e pendências nunca devem ser somadas como liquidação confirmada.

## 19. Critérios de aceitação

| ID | Critério |
|---|---|
| CA-01 | Importação OFX com origem e normalização corretas |
| CA-02 | Importação CSV com origem e normalização corretas |
| CA-03 | Integração ERP identifica origem e IDs externos |
| CA-04 | Reimportação não duplica efeitos |
| CA-05 | Correspondência exata gera sugestão rastreável |
| CA-06 | Correspondência provável respeita política de revisão |
| CA-07 | Divergência exige alçada/revisão |
| CA-08 | Ambiguidade bloqueia confirmação automática |
| CA-09 | Confirmação é atômica |
| CA-10 | Usuário sem permissão não confirma |
| CA-11 | Isolamento entre organizações é garantido |
| CA-12 | Liquidação parcial calcula saldo corretamente |
| CA-13 | Liquidação agrupada respeita limites de cada registro |
| CA-14 | Estorno preserva original e recalcula saldos |
| CA-15 | Requisições repetidas são idempotentes |
| CA-16 | Concorrência não permite dupla alocação |
| CA-17 | Auditoria reconstrói o histórico |
| CA-18 | Financeiro recebe apenas estados validados |
| CA-19 | Governança distingue pendência de confirmação |
| CA-20 | Falha transacional resulta em rollback integral |

## 20. Matriz mínima de testes

Cobrir: extrato sem correspondência; exata; provável; divergente; ambígua; duplicada; parcial; agrupada; transferência interna; tarifa; estorno; reversão repetida; movimento já alocado; título cancelado/baixado; concorrência; tenant cruzado; falta de autorização; falha de persistência; falha de auditoria; repetição de requisição; dados ERP incompletos; exportação ERP; consolidação no Financeiro e indicadores na Governança.

## 21. Não conformidades bloqueantes

Bloqueiam homologação da funcionalidade afetada:
- sugestão tratada como liquidação;
- decisão sem prova/registro;
- status atualizado sem operação financeira correspondente;
- sucesso após falha de persistência/auditoria;
- liquidação/alocação duplicada ou acima do saldo;
- exclusão de evidência histórica;
- confirmação sem autorização;
- vazamento entre organizações;
- pendência contabilizada como valor confirmado;
- bypass de alçada no endpoint;
- IA autorizando liquidação sem política e aprovação explícitas.

## 22. Ordem de implementação

1. Mapear entidades, estado real, constraints, grants e RLS.
2. Fechar integridade transacional e segurança.
3. Consolidar motor de correspondência e fila.
4. Integrar OFX/CSV/ERP com identidade canônica.
5. Integrar Financeiro, DRE e Governança.
6. Homologar por organização/ambiente com testes automatizados e evidências operacionais.

## 23. Governança de versão

Mudanças exigem justificativa, análise de impacto nos módulos, atualização de versão, atualização de testes e homologação. A matriz de aderência é documento vivo separado: pode evoluir sem alterar a baseline normativa.

## 24. Declaração

> Nenhuma movimentação financeira se torna verdade consolidada apenas porque foi importada, reconhecida ou sugerida por algoritmo. Ela precisa passar por regras verificáveis, decisões autorizadas, liquidação consistente e registros rastreáveis.

**RSBUILD OS — Governança, Integridade e Inteligência Operacional.**
