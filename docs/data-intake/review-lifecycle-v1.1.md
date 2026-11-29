# Data Intake — ciclo de revisão V1.1

## Estados e transições

O ciclo é linear e sem reabertura automática:

- `received → under_review`: iniciar análise.
- `under_review → accepted`: aceitar após conferência.
- `under_review → rejected`: rejeitar após conferência.

Transições puladas, reversas e alterações de estados terminais retornam conflito. A API exige sessão, membership, papel owner/admin/operator e entitlement Finance. O ator é derivado da sessão no servidor.

## Atomicidade e auditoria

A função `transition_organization_document` bloqueia a linha do documento, valida o estado atual, atualiza o estado e insere o evento correspondente na mesma transação PostgreSQL. A função é executável somente por `service_role`; a autorização do usuário final é feita pela rota antes da chamada.

Eventos não aceitam UPDATE, DELETE ou TRUNCATE. Como a tabela usa relacionamentos com exclusão em cascata, a exclusão do documento ou da organização que contenha eventos também é bloqueada pelo trigger; a retenção deve ser tratada por política administrativa explícita, não por exclusão operacional comum. Como em qualquer banco, superusuários e operações administrativas capazes de desabilitar triggers permanecem fora da garantia da aplicação.

## Interface

A Central de documentos apresenta ações contextuais: iniciar análise para documentos recebidos; aceitar ou rejeitar documentos em análise. Estados terminais não exibem ações. Após a ação, a lista é recarregada da API; não há atualização otimista.

## Limites e homologação

- A V1.1 não executa OCR, parsing, extração por IA nem lançamentos financeiros.
- Aceitar/rejeitar representa decisão documental, não aprovação de pagamento.
- A homologação exige executar a migration e os testes pgTAP em QA isolado, incluindo transições concorrentes, RLS e autorização por perfil. Testes unitários não substituem a homologação do banco.
