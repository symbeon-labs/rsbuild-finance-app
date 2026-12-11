# Spec — Reconciliação Financeira V1

**Status:** proposta para revisão
**Escopo:** ciclo completo `importação → conciliação → baixa → estorno` para títulos a receber e a pagar
**Base verificada em:** `main` @ `fbfc122` + migrations aplicadas até `20261209000001`

---

## 1. Glossário canônico (resolve ambiguidades)

Hoje os mesmos conceitos aparecem com nomes diferentes no código e na UI. Esta spec fixa a terminologia:

| Termo canônico | Significado | Nunca usar para |
|---|---|---|
| **Movimento bancário** | Linha de `financial_records` importada de OFX/XLSX/Ciclo Mensal | — |
| **Título** | Obrigação em `receivable_titles` (cliente deve) ou `payable_titles` (devemos a fornecedor) | "conta a receber/pagar" na UI técnica |
| **Conciliação** | Atestado de que um movimento bancário corresponde a um título (ou foi classificado) | Baixa |
| **Alocação** | Vínculo movimento↔título com valor em `settlements` (receber) ou `payable_payment_allocations` (pagar) | — |
| **Baixa** | Consequência da alocação: `paid_amount_minor`/`balance_minor` do título atualizados | Lançamento manual sem movimento |
| **Estorno** | Reversão auditável de uma alocação/baixa | DELETE físico |
| **Decisão de conciliação** | Registro humano em `reconciliation_decisions` (`manual_match`, `unmatch`, `erp_match`) | Substituto de alocação |

**Regra de ouro:** conciliação e baixa são etapas distintas. Um movimento pode estar `conciliado` sem que o título esteja `baixado` (alocação parcial), e um título pode estar `baixado` apenas via alocação — nunca por update manual de status.

---

## 2. Estados canônicos

### 2.1 Movimento bancário (`financial_records.status`)

```
pendente ──► conciliado   (totalmente alocado a título/títulos)
    │
    └──► ignorado         (classificado como não-financeiro / duplicata resolvida)
```

- `conciliado` é derivado: o RPC só marca quando `amount_minor <= soma das alocações ativas` do movimento.
- Não existe transição `conciliado → pendente` automática; estorno de alocação deve reavaliar e rebaixar para `pendente` se necessário (ver §5).

### 2.2 Título a receber (`receivable_titles.status`)

```
pendente ──► parcial ──► baixado
    │           │
    └───────────┴──► cancelado   (estorno total ou cancelamento manual)
```

### 2.3 Título a pagar (`payable_titles.status`)

```
open ──► partially_paid ──► paid
  │           │
  └───────────┴──► cancelled
```

### 2.4 Alocação

| Lado | Tabela | status |
|---|---|---|
| Receber | `settlements` | `confirmada` → `exportada` → `estornada` |
| Pagar | `payable_payment_allocations` | `confirmed` → `reversed` |

**Assimetrias a eliminar (§5):**
- `settlements` não tem `reversed_at`/`reversed_by` com trigger de integridade (payables tem).
- `estornada` em settlements não tem RPC de reversão; `reversed` em payables também não tem RPC — ambos dependem de update manual.

---

## 3. Fluxo canônico (único caminho de escrita)

```
1. INGESTÃO
   Ciclo Mensal / Importações / Data Intake
   → financial_records (status='pendente')
   → receivable_titles/payable_titles (status='pendente'/'open')

2. SUGESTÃO (read-only)
   GET /api/reconciliation/bank-suggestions
   → pares movimento↔título ranqueados (valor, data, contraparte)

3. ALOCAÇÃO (escrita transacional — RPC confirm_bank_title_allocation)
   POST /api/reconciliation/allocations  [NOVO endpoint fino sobre a RPC]
   → valida direção, saldo, idempotência, FOR UPDATE
   → insere settlements/payable_payment_allocations
   → atualiza paid_amount_minor/balance_minor/status do título
   → marca financial_records.status='conciliado' quando coberto

4. DECISÃO HUMANA (auditoria)
   POST /api/reconciliation-decisions
   → manual_match / unmatch / erp_match
   → NÃO altera saldos; apenas registra justificativa

5. EXPORTAÇÃO ERP
   settlements.status: confirmada → exportada (após sync Omie)

6. ESTORNO (NOVO — RPC reverse_bank_title_allocation)
   → marca alocação estornada/reversed
   → recalcula paid_amount_minor/balance_minor/status do título
   → rebaixa financial_records para 'pendente' se necessário
   → exige owner/admin + justification obrigatória
```

---

## 4. O que já existe vs. lacunas

### ✅ Existe e funciona

- RPC `confirm_bank_title_allocation`: alocação multi-movimento, parcial, bidirecional, idempotente (`idempotency_key`), `FOR UPDATE`, direção validada.
- Status `parcial`/`partially_paid` nos títulos com `paid_amount_minor`/`balance_minor`.
- `reconciliation_decisions` auditável com sync de `financial_records.status`.
- `settlements` com `financial_record_id` + `idempotency_key` + unique index.
- `payable_payment_allocations` com trigger que exige `reversed_at`/`reversed_by`.
- Dedupe de títulos por `deduplication_key` e de movimentos por chave de importação.

### ❌ Lacunas (ordenadas por risco)

| # | Lacuna | Risco | Proposta |
|---|---|---|---|
| L1 | `POST /api/settlements` grava baixa **sem** vínculo a movimento e **sem** atualizar saldo do título — segundo caminho de escrita paralelo à RPC | Divergência silenciosa título×baixa | Deprecar ou fazer a rota delegar à RPC; baixas manuais devem exigir `financial_record_id` ou status próprio `manual` fora do fluxo bancário |
| L2 | Não existe RPC/endpoint de **estorno** de alocação | Baixa errada é irreversível sem SQL manual | `reverse_bank_title_allocation` + endpoint `/api/reconciliation/allocations/[id]/reverse` |
| L3 | `settlements` (receber) não tem integridade de estorno (`reversed_at/by` + trigger como payables) | Estorno sem ator/data auditável | Migration espelhando o padrão de `payable_payment_allocations` |
| L4 | `reconciliation-decisions` com `unmatch` marca registro `pendente` mas **não reverte alocações** existentes | Estado inconsistente: decisão diz "não conciliado" mas settlement continua ativo | `unmatch` deve exigir que não haja alocação ativa, ou cascatear estorno |
| L5 | `financial_records.status='conciliado'` é setado por dois caminhos (RPC e decisions) sem dono claro | Deriva de estado | Tornar `conciliado` exclusivamente derivado de alocação ativa; `reconciliation_decisions` vira só auditoria |
| L6 | Sugestões de match (`bank-suggestions`, 28 linhas) — cobertura de regras desconhecida | Match 100% manual = gargalo operacional | Documentar regras atuais; fase 2: score por valor exato → tolerância ±x% → data ±N dias → contraparte normalizada |
| L7 | `settlements.status='exportada'` sem transição automatizada visível | Baixa exportada ao Omie pode divergir do ERP | Integrar com `erp-export-config`/`erp-movements` existentes |
| L8 | Baixa manual pura (sem movimento bancário, ex.: compensação) não tem representação canônica | Casos reais de negócio sem caminho | **Decidido:** baixa manual é válida → `settlements`/`payable_payment_allocations` aceitam `financial_record_id NULL` + `settlement_origin='manual'`, com a mesma RPC transacional atualizando saldo do título |

---

## 5. Mudanças propostas (por PR)

### PR-R1 — Spec + baixa manual canônica ✅ implementada (`feat/reconciliation-manual-settlement`)
- Doc esta spec.
- Migration `20261210000000_manual_settlement_origin.sql`: `settlement_origin text default 'bank' check in ('bank','manual')` em `settlements` e `payable_payment_allocations`; RPC `confirm_manual_settlement` (FOR UPDATE, saldo, status do título, idempotência, justificativa ≥10 chars, security invoker).
- Nova rota `POST /api/reconciliation/manual-settlements` (owner/admin, módulos finance+reconciliation) delegando à RPC por item, com resultado por item.
- **`POST /api/settlements` mantido sem alteração** para não colidir com a PR #223 em voo; a deprecação/delegação dele fica para PR-R3 ou follow-up pós-merge da #223.
- `settlement_origin='manual'` + `financial_record_id NULL` distingue baixa sem lastro; alocação bancária continua `origin='bank'` via default.
- Testes: `supabase/tests/manual_settlement_origin.test.sql` (pgTAP estrutural).

### PR-R2 — Estorno transacional
- Migration: `reverse_bank_title_allocation(p_allocation_id, p_direction, p_justification)` — security invoker, `FOR UPDATE`, recalcula título, rebaixa movimento se necessário, idempotente.
- Alinhar `settlements` ao padrão `reversed_at`/`reversed_by` + trigger (espelhar payables).
- Endpoint `POST /api/reconciliation/allocations/reverse` (owner/admin).
- Testes pgTAP: estorno total, estorno parcial (se suportado), dupla chamada idempotente, movimento rebaixado corretamente.

### PR-R3 — Unmatch coerente
- `unmatch` em `reconciliation-decisions`: se houver alocação ativa para o registro, retornar `409 allocation_active` exigindo estorno antes; ou executar estorno cascateado com justificativa.
- Remover sync direto de `financial_records.status` pela rota de decisions (deixar só a RPC mandar).

### PR-R4 — Sugestões e dashboard de reconciliação
- Documentar/endurecer regras de `bank-suggestions`.
- Painel: movimentos pendentes × títulos abertos, aging de títulos (`pendente`/`parcial` vencidos), alocações estornadas no período.

---

## 6. Invariantes (o que nunca pode acontecer)

1. `paid_amount_minor + balance_minor = amount_minor` para todo título não cancelado (ou `balance_minor IS NULL` tratado como `amount - paid`).
2. Nenhum movimento tem alocações ativas somando mais que `amount_minor`.
3. Nenhum título tem `balance_minor < 0` ou `> amount_minor`.
4. Toda transição de status de título/alocação tem `actor_id` + `created_at` + justificativa quando destrutiva (estorno/cancelamento).
5. Reimportação de OFX/XLSX/títulos é idempotente (já coberto por `deduplication_key`, FITID e `idempotency_key` — PRs #223/#225).
6. `conciliado`/`baixado` nunca são escritos por update direto de UI — somente via RPC.

---

## 7. Não-objetivos desta spec

- Matching automático por ML/IA (fase posterior; V1 é sugestão determinística + decisão humana).
- Multi-moeda (schema fixa `BRL`; `currency char(3)` existe em payable mas V1 assume BRL).
- Reconciliação de cartão de crédito / antecipações (fora do modelo extrato↔título).
- Integração Omie write (só leitura #226 e export via `erp-export-config` já existentes).

---

## 8. Perguntas em aberto para o negócio

1. ~~**Baixa manual sem banco**~~ → **Decidido:** existe e é válida (compensação, perdão, ajuste). Ver PR-R1.
2. **Estorno parcial**: estornar parte de uma alocação é necessário ou estorno é sempre da alocação inteira?
3. **Juros/multa**: títulos vencidos geram encargos? Se sim, precisam de campos `fine_amount_minor`/`interest_amount_minor` — fora desta spec mas afeta `balance_minor`.
4. **Dono da conciliação**: operator pode alocar ou só sugerir e owner/admin confirma? (hoje RPC exige só `authenticated` + RLS — definir alçada). Baixa manual já proposta como owner/admin.
