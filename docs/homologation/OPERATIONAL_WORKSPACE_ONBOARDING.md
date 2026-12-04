# Regra de Homologação — Preparação de Workspace Operacional

**Status:** regra vigente a partir do ciclo de validação de novembro/2026 (Mundo do Sabor).

## Princípio

Nenhum workspace operacional de empresa cliente é liberado para uso direto com dados reais sem antes passar por uma **homologação de ciclo mensal completo**. A plataforma só é considerada pronta para operar quando o ciclo real da empresa — extratos bancários + títulos do ERP — foi importado, conciliado e validado em ambiente QA.

## Fluxo obrigatório

```
1. RECEBIMENTO DO CICLO      → empresa envia pacote do mês fechado
                                 (extratos OFX/CSV + exportações de títulos)
2. VALIDAÇÃO EM QA           → importar no workspace *_qa da organização
                                 e executar conciliação completa
3. PREPARAÇÃO DO WORKSPACE   → cadastrar particularidades da operação
                                 (ver checklist abaixo)
4. LIBERAÇÃO EM PRODUÇÃO     → somente após QA aprovado, liberar o workspace
                                 operacional da empresa
```

## Checklist de preparação do workspace (etapa 3)

Antes de liberar a empresa, o ambiente operacional deve conter:

### Cadastros-base

- [ ] **Contas bancárias** registradas em `WORKSPACES → dados → Contas bancárias`, com `bank_code`, `branch_id` e número da conta **exatamente como constam no OFX** (BANKID/BRANCHID/ACCTID). Sem esses identificadores a vinculação automática não ocorre.
- [ ] **Relacionamentos** semeados com principais clientes e fornecedores (CPF/CNPJ, classificações).
- [ ] Módulos e licenças conferidos (`finance`, `reconciliation`, `audit`, `logistics` conforme operação).

### Dados do ciclo de homologação

- [ ] Todos os extratos do mês importados (um arquivo por conta).
- [ ] Títulos a receber e a pagar importados.
- [ ] Conciliação executada até estabilizar: pendências de cadastro revisadas na aba **dados**.
- [ ] Divergências e não identificados classificados (erro de dado vs. comportamento esperado, ex.: liquidações via Omie.CASH/caixinhas que não geram movimento bancário).
- [ ] Lote de baixas exportado e conferido contra o ERP.

## Particularidades a mapear por empresa

Cada operação tem sutilezas que devem ser registradas durante a homologação:

| Item | Exemplos observados (Mundo do Sabor) |
|---|---|
| Múltiplas contas por instituição | 4 contas Itaú + 3 Safra + 1 Bradesco sob o mesmo CNPJ |
| Contas internas do ERP | Omie.CASH e caixinhas liquidam títulos sem extrato bancário |
| Contas a pagar recorrentes | Despesas fixas que se repetem todo ciclo |
| Recebíveis de cartão | Safrapay/acquirentes — avaliar se entram como títulos ou como extrato separado |
| Frente/loja por conta | Quando a empresa separa resultado por ponto de venda |

## Critérios de saída da homologação

- Taxa de conciliação automática documentada (matches automáticos vs. revisão manual).
- Pendências de cadastro zeradas ou justificadas.
- Nenhum registro duplicado entre contas e extratos.
- Usuário operacional da empresa executou o fluxo ponta a ponta com sucesso.

## Referências

- Cadastro de relacionamentos: `docs/cadastro-relacionamentos/v1-scope.md`
- Detecção de contrapartes: `lib/counterparty-detection.ts`
- Motor de conciliação: `lib/reconciliation.ts`
