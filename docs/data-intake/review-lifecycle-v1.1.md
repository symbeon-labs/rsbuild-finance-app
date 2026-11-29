# Data Intake — ciclo de revisão V1.1

## Estados e transições

O ciclo é deliberadamente linear e sem reabertura automática:

- `received → under_review`: iniciar análise.
- `under_review → accepted`: aceitar após conferência.
- `under_review → rejected`: rejeitar após conferência.

Transições puladas, reversas e alterações de estados terminais retornam conflito. A API exige sessão, membership, papel owner/admin/operator e entitlement Finance. O usuário e a organização são validados no servidor; o cliente não escolhe o ator.

## Atomicidade e auditoria

A função `transition_organization_document` bloqueia a linha do documento, valida o estado atual, atualiza o estado e insere o evento correspondente na mesma transação PostgreSQL. A função é executável somente por `service_role`; a autorização do usuário final é feita pela rota antes da chamada.

A tabela `organization_document_events` passa a rejeitar UPDATE e DELETE por trigger. Os eventos de revisão guardam estado anterior, estado novo e nota opcional (máximo 1.000 caracteres).

## Interface

A Central de documentos apresenta ações conforme o estado atual: iniciar análise, aceitar ou rejeitar. Após a ação, a lista é recarregada a partir da API; não há atualização otimista que possa exibir uma decisão não persistida.

## Limites

- A V1.1 não executa OCR, parsing, extração por IA nem lançamentos financeiros.
- Aceitar/rejeitar representa decisão documental, não aprovação de pagamento ou autorização financeira.
- A homologação de integração exige executar a migration e testar com organização QA isolada. A criação do código e dos testes unitários não constitui homologação do banco ou do ambiente.
