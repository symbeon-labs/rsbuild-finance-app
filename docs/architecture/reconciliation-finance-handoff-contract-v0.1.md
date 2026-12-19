# Contrato de handoff — Conciliação → Finanças

**Versão:** 0.1.0 (proposta)  
**Estado:** especificação técnica para validação; não representa ainda um contrato ativo de API ou banco.

## Princípio

Conciliação prepara e atesta a qualidade dos dados. Finanças consome apenas registros elegíveis segundo uma política explícita. Governança lê o estado consolidado e as exceções, sem duplicar operações.

## Entidades lógicas

### ReconciliationBatch
Representa o ciclo de preparação por organização, período de competência e conjunto de fontes.

Campos mínimos:
- `id`, `organization_id`, `competence` (mês, primeiro dia), `status`
- `source_batch_ids[]`, `source_artifact_ids[]`
- `created_by`, `review_owner_id`, `approved_by`
- `opened_at`, `submitted_at`, `approved_at`, `closed_at`
- `version`, `metadata`

### ReconciliationItem
Representa um registro financeiro ou título dentro do ciclo.

Campos mínimos:
- `id`, `organization_id`, `batch_id`
- `source_type`, `source_id`, `financial_record_id?`, `title_id?`
- `match_status`, `classification_status`, `eligibility_status`
- `amount_minor`, `currency`, `evidence_refs[]`
- `reviewed_by?`, `reviewed_at?`, `reason?`

### FinanceConsolidation
Representa um snapshot/versionamento do conjunto aprovado que Finanças consome.

Campos mínimos:
- `id`, `organization_id`, `reconciliation_batch_id`, `competence`
- `status` (`preparing | consolidated | superseded | reopened`)
- `record_count`, `gross_in_minor`, `gross_out_minor`, `eligible_in_minor`, `eligible_out_minor`
- `excluded_count`, `review_pending_count`, `source_fingerprint`
- `created_by`, `created_at`, `consolidated_at`

## Estados de ciclo propostos

`received → parsed → validated → needs_review → reviewed → approved → closed → consolidated`

Estados alternativos:
- `matched`: correspondência aceita entre fontes; não significa baixa.
- `rejected`: entrada rejeitada com motivo.
- `excluded`: fora do escopo de consolidação, com justificativa e ator.
- `reopened`: ciclo reaberto por usuário autorizado, com evento append-only.
- `superseded`: snapshot substituído por nova versão após reabertura/retificação.

Transições devem ser controladas no servidor e no banco; o cliente nunca define diretamente `approved`, `closed` ou `consolidated`.

## Política de elegibilidade

Um item só pode integrar o conjunto fechado quando:
1. Pertence à mesma organização e competência do lote.
2. Tem fonte identificável e vínculo de proveniência.
3. Passou por validação estrutural e deduplicação.
4. Foi conciliado ou teve divergência formalmente resolvida.
5. Tem classificação DRE aprovada ou tratamento explicitamente excluído.
6. Não está em revisão, rejeitado, estornado ou com baixa revertida sem nova validação.
7. Não viola invariantes de valor, moeda, rateio ou integridade referencial.

Classificação automática `suggested` é uma sugestão de regra, não uma aprovação humana. `overridden` representa classificação manual persistida na implementação atual; a semântica de aprovação precisa ser formalizada antes de reutilizá-la como estado final. Recomenda-se um evento explícito `classification_approved` ou status `approved`, sem sobrescrever a trilha histórica.

## Invariantes financeiras

- Valores monetários são armazenados e transmitidos em unidades menores inteiras (`amount_minor`).
- Soma de alocações deve ser exatamente igual ao valor absoluto do movimento.
- Saldo de conta, movimento bancário, título ERP e liquidação são entidades diferentes.
- Uma liquidação pode ser parcial e não deve duplicar receita/despesa.
- Transferência entre contas próprias, aporte, empréstimo, estorno e baixa de recebível não são automaticamente receita operacional.
- Arquivo original e payload bruto permanecem preservados; correções são eventos/versionamentos.
- Idempotência por organização e chave de origem deve ser preservada.
- Fechamento é imutável na versão fechada; retificação cria nova versão e marca a anterior como superseded.

## Contrato de leitura para Finanças

Finanças deve receber um envelope versionado:

```ts
type FinanceHandoff = {
  contractVersion: "0.1.0";
  organizationId: string;
  reconciliationBatchId: string;
  consolidationId: string;
  competence: string; // YYYY-MM-01
  status: "preparing" | "consolidated" | "superseded" | "reopened";
  sourceFingerprint: string;
  counts: {
    source: number;
    eligible: number;
    excluded: number;
    pendingReview: number;
    rejected: number;
  };
  totalsMinor: {
    grossIncoming: number;
    grossOutgoing: number;
    eligibleIncoming: number;
    eligibleOutgoing: number;
  };
  eligibilityPolicyVersion: string;
  closedAt: string | null;
  closedBy: string | null;
};
```

## Acesso e segurança

- Todas as entidades carregam `organization_id`.
- RLS habilitada em tabelas expostas e políticas com membership explícito.
- Toda rota usa guard server-side para organização, capability e papel.
- Operador pode importar, preparar e revisar conforme política; aprovação/fechamento exige papel explicitamente autorizado.
- A Torre de Controle consome somente projeções agregadas autorizadas e oferece drill-down com revalidação de acesso.
- Views expostas devem usar `security_invoker = true` quando precisarem respeitar RLS das tabelas subjacentes.
- Nenhuma chave service-role ou autorização baseada em user_metadata pode chegar ao cliente.

## API conceitual

- `GET /api/reconciliation/review-queue?organizationId=&competence=&cursor=`
- `POST /api/reconciliation/review-items/:id/decision`
- `POST /api/reconciliation/batches/:id/submit`
- `POST /api/reconciliation/batches/:id/approve`
- `POST /api/reconciliation/batches/:id/close`
- `GET /api/finance/consolidations?organizationId=&competence=`
- `GET /api/finance/consolidations/:id`
- `GET /api/governance/overview?organizationId=`

Os endpoints acima são nomes conceituais. Não criar rotas com esses contratos antes de mapear e reaproveitar os endpoints atuais e aprovar a matriz de autorização.

## Critérios de teste

- Reimportação do mesmo arquivo não duplica registros.
- Duplicidade parcial entre arquivos não duplica movimentos.
- Movimento sem contraparte vai para revisão.
- Divergência de valor/data não é autoaprovada.
- Rateio soma 100% e os valores em centavos fecham exatamente.
- Baixa parcial mantém saldo e não duplica DRE.
- Estorno reabre elegibilidade e exige nova validação.
- Fechamento rejeita itens pendentes.
- Reabertura preserva versão anterior e trilha.
- Tenant A não lê, altera nem fecha dados do Tenant B.
- Usuário viewer não executa revisão; operator não fecha se a matriz não autorizar; admin/owner só executam ações previstas explicitamente.
