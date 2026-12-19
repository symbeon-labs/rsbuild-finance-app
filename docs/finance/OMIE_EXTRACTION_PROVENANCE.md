# Omie — mapa de extração, transformação e persistência

**Escopo auditado:** branch `main`, commit `a7ad6094d1bf2ba784f037389e5cb2baae20d4ea`.
**Objetivo:** registrar o caminho real da sincronização de títulos e as lacunas de procedência.

## 1. Fluxo observado antes desta alteração

| Etapa | Arquivo / função | Responsabilidade |
|---|---|---|
| Entrada HTTP | `app/api/omie/sync-titles/route.ts` · `POST` | Recebe `organizationId`, exige sessão/membership/capability `finance` e resolve credencial da organização. |
| Credenciais | `lib/erp-credentials-store.ts` · `resolveStoredOrgOmieCredentials` | Recupera credenciais do cofre por organização. |
| Enriquecimento | `lib/omie/title-sync.ts` · `fetchOmieEnrichment` | Consulta cadastro de clientes, categorias e contas correntes; mantém mapas em memória. |
| Extração de títulos | `lib/omie/title-sync.ts` · `fetchOpenOmieTitles` → `fetchPages` | Pagina `ListarContasPagar` e `ListarContasReceber`, 100 registros por página, filtrando títulos em aberto. |
| Transporte | `lib/omie/read-only-client.ts` · `executeOmieCall` | Valida a allowlist read-only, envia POST à API Omie, aplica timeout e retry/rate-limit. |
| Transformação | `lib/omie/title-sync.ts` · `mapOmieTitle` | Converte datas, valores para centavos, status, contraparte, categoria, conta e referência externa. |
| Persistência | `app/api/omie/sync-titles/route.ts` · `upsertSide` | Faz upsert em `payable_titles` e `receivable_titles`, usando `organization_id,deduplication_key`. |
| Auditoria anterior | mesma rota · `recordAuditEvent` | Registrava um evento resumido depois da sincronização, sem uma linha de execução por extração e sem vínculo individual entre título e execução. |

## 2. Problemas identificados na auditoria

1. **A rota POST de sincronização não aplicava o gate QA/sandbox** existente na rota GET legada `/api/omie/titles`. A correção adiciona o gate antes de consultar o Omie.
2. **Não havia um registro durável de execução** em `integration_runs`; o timestamp retornado era gerado ao final da operação.
3. **Os títulos não guardavam a execução que os originou.** A migration adiciona `source_extraction_id` com FK para `integration_runs`.
4. **Não havia evidência individual por título sincronizado.** A rota passa a gravar `integration_records` com identificador externo, resultado e hash SHA-256 da representação normalizada.
5. **O hash não é do payload HTTP bruto.** O cliente atual descarta a resposta bruta depois do parse. A evidência nesta PR é do registro normalizado, e não deve ser descrita como prova criptográfica do payload original.
6. **A identidade da empresa Omie ainda não é confrontada com um CNPJ/identificador esperado da organização.** A credencial é resolvida por `organization_id`, mas isso não prova por si só que a conta Omie autorizada corresponde à entidade legal esperada.
7. **O enriquecimento consulta listas de clientes, categorias e contas correntes.** Os dados são mantidos em memória e usados para mapear os títulos; não há, neste fluxo, persistência integral dessas listas. A minimização de campos e a validação do identificador da empresa devem ser fechadas antes de liberar produção.
8. **O mapeador atual considera título parcial, mas inicializa `paid_amount_minor` em zero e `balance_minor` no valor original.** Isso merece correção específica antes de usar esses campos como saldo financeiro autoritativo.
9. **O fechamento de títulos ausentes só ocorre quando ambas as listas são consideradas completas por lado.** A regra atual deve ser mantida sob testes de paginação e revisão antes de confiar nela como liquidação financeira; ausência na lista de abertos não deve ser tratada como prova de pagamento.

## 3. Alterações desta PR

- Cria registro `integration_runs` antes de iniciar chamadas ao Omie.
- Registra estado `running`, depois `completed`, `partial` ou `failed`, com horários e resumo.
- Registra `integration_records` por título normalizado, com SHA-256 da representação normalizada.
- Vincula o título ao último `source_extraction_id` por meio de FK para a execução.
- Impede execução de sincronização fora de QA/sandbox.
- Se não for possível criar o registro de execução, a rota falha antes de chamar o Omie.

## 4. Limites / próximos critérios de homologação

Esta PR melhora a rastreabilidade, mas não fecha todos os requisitos de integridade:

- Capturar hash do payload bruto por página, sem armazenar PII desnecessária.
- Validar identidade da empresa/conta Omie contra identificador legal esperado por organização.
- Definir allowlist de campos por endpoint e rejeitar/quarentenar campos ou registros fora do contrato.
- Tratar divergências entre total reportado, páginas recebidas e registros mapeados.
- Corrigir semântica de títulos parciais e impedir que ausência em lista de abertos produza baixa implícita.
- Adicionar testes de integração para falha no início/finalização da auditoria, isolamento tenant, paginação incompleta e reexecução.

**Não aplicar a migration nem liberar produção antes de CI, revisão e homologação no QA.**
