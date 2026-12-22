# Omie — proveniência da extração de títulos

**Origem:** PR #274 (draft, 2026-12-19), recriada limpa sobre a main em
2026-12-22. A revisão encontrou dois valores que o schema rejeita —
`integration_runs.status='completed'` e `integration_records.outcome='accepted'`
— e um gate QA que a main já tinha (`requireOmieGate` em
`lib/api/omie-gate.ts`, incluindo o operacional Mundo do Sabor promovido após
homologação). O núcleo que faltava era a trilha de proveniência.

## Fluxo atual

| Etapa | Arquivo / função | Responsabilidade |
|---|---|---|
| Entrada HTTP | `app/api/omie/sync-titles/route.ts` · `POST` | Sessão/membership, `requireOmieGate`, credenciais do cofre por organização, cooldown e janela incremental. |
| Abertura da trilha | mesma rota | Insere `integration_runs` (`running`, `read_only`, adapter `omie-title-sync-v2`) **antes** de qualquer chamada ao Omie; se falhar, responde 503 e nada é consultado. |
| Extração | `lib/omie/title-sync.ts` | Enriquecimento + títulos abertos paginados (full ou incremental), somente leitura. |
| Persistência | `upsertSide` | Upsert idempotente em `payable_titles`/`receivable_titles` com `source_extraction_id` do run e estado local preservado. |
| Evidência | `lib/omie/extraction-provenance.ts` | Uma linha `integration_records` por título normalizado: id externo, SHA-256 da representação normalizada e `details.disposition='accepted'`. |
| Fechamento | mesma rota | Run vira `succeeded` (leitura completa), `partial` (incompleta) ou `failed` (exceção, best effort), com resumo de contagens; `audit_events` referencia o `extractionId`. |

## Valores e schema

Os checks reais (`20261104210850_d02_managed_persistence.sql`) aceitam
`status in ('pending','running','succeeded','partial','failed','cancelled')` e
`outcome in ('matched','unmatched','rejected','error')`. Por isso o sucesso é
`succeeded` e o título sincronizado usa `outcome='matched'` com a disposição
real em `details` — sem exigir migration prévia. O teste
`tests/omie-extraction-provenance.test.ts` cruza os valores do código com os
checks do schema para a regressão da #274 não voltar.

## Migration e ordem de subida

`20261226000000_omie_extraction_provenance.sql` adiciona
`source_extraction_id` aos dois lados com FK composta
`(organization_id, source_extraction_id) → integration_runs(organization_id, id)`.
O código tolera a coluna ainda ausente: regrava sem o vínculo e sinaliza
`source_extraction_linked=false` no resumo do run, em vez de quebrar o sync
operacional. A evidência em `integration_records` grava desde já, pois a
tabela existe desde o baseline. Aplicar a migration continua sendo o passo
para o vínculo título→run passar a persistir.

## Limites conhecidos

- O hash é da representação normalizada, não do payload HTTP bruto (o cliente
  read-only descarta a resposta após o parse). Não é prova criptográfica do
  payload original.
- Modos `history`, `movements` e `products` mantêm auditoria própria
  (`audit_events`/snapshots) e ainda não abrem `integration_runs`.
- A identidade legal da empresa Omie (CNPJ) ainda não é confrontada com o
  identificador esperado da organização; a credencial é resolvida por
  `organization_id`.
- Ausência na lista de abertos continua fechando título local só com leitura
  completa; não é prova de pagamento.
