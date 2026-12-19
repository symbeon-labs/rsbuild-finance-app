# Rubi — execução de tarefas

A Rubi é o único agente de produto. Este documento descreve como ela passa a executar tarefas com IA, o que continua só em proposta, e o handoff dos PRs anteriores.

A migration `supabase/migrations/20261215000000_rubi_task_execution.sql` **não foi aplicada**. Sem ela, e sem um grant ativo, a execução fica desligada. O chat contextual continua.

## Arquitetura

O canal continua em `POST /api/rubi/assist`. A allowlist de e-mail de `canAccessRubiAdvancedChannel` não muda.

1. Se o cliente manda `selectedReconciliation`, a resposta é local. Descrição bancária, documento e contraparte não vão para um LLM.
2. Sem `GEMINI_API_KEY`, `GROQ_API_KEY` e `OPENROUTER_API_KEY`, a resposta também é local e a interface mostra **IA não configurada**.
3. Com provedor, a Rubi só oferece ferramentas quando o kill switch global está desligado, existe grant ativo e não expirado do agente `rubi` para a organização da sessão, o ambiente do slug está em `entitled_environments`, produção está em modo `contractual`, a skill do catálogo está visível para os módulos licenciados e a capacidade está no grant.
4. Gemini é o único provedor com function calling (`generateContent` + `functionDeclarations`). Groq e OpenRouter seguem só texto.
5. Leitura executa na hora, com o cliente Supabase da sessão e `organization_id` da membership. Não há service role.
6. Escrita cria uma linha em `agent_action_proposals`. A chave de idempotência só reaproveita uma proposta ainda pendente, e só quando a ferramenta, a impressão e o hash do payload são os mesmos. Uma proposta recusada ou já executada não bloqueia um pedido novo. A confirmação em `POST /api/rubi/proposals/:id` recalcula a prévia dos mesmos registros da proposta, exige grant ativo, ambiente habilitado e kill switch desligado, e só aplica se o hash e a impressão coincidirem com o que foi guardado. Se os dados mudaram ou a execução foi desligada, nada é aplicado. A recusa continua disponível. A classificação confirmada grava as contas e marca a proposta na mesma transação.
7. Chamadas pedidas, recusadas ou falhas vão para `audit_events` por `record_rubi_tool_audit`, com parâmetros redigidos. Proposta, confirmação e execução são gravadas pelas funções da proposta, não por essa RPC. O uso de tokens entra só por `record_rubi_llm_usage`: qualquer papel da organização com grant ativo, inteiro de 1 a 8192 por linha, e o metadado é montado no banco. Um turno acima de 8192 vira várias linhas. A soma do dia é `rubi_tokens_used_today`. Leitura ou gravação do medidor que falha pausa as ferramentas em vez de seguir sem teto.

O motor JEV (`TypeSafe`, modelo `jev-1.14.0`, contrato `state+questions`) é um ponto de extensão. `consultJevDecisor` devolve `jev_not_configured` e não faz chamada de rede.

A camada `intelligence_assignments` continua sendo o registro canônico de integração, mas **não** é o interruptor de execução. O allowlist de runtime da Rubi é `agent_organization_grants.capabilities`. O membro não ganha `SELECT` no cadastro global de agentes: a sessão lê só o grant da Rubi por `read_rubi_organization_grant`.

`POST /api/reconciliation-decisions` não é chamado. O bypass de operador documentado no PR #206 permanece em aberto.

## Como ligar por organização

A ausência de grant significa execução desligada. Suspender o grant desliga a organização. O kill switch global prevalece sobre o grant.

Depois de aplicar a migration manualmente, em homologação:

```sql
insert into public.agent_organization_grants (
  agent_id, organization_id, capabilities, status, access_mode, entitled_environments
)
select a.id, o.id,
  '["generate_executive_memo","reconcile_bank_statement"]'::jsonb,
  'active',
  'contractual',
  array['production']::text[]
from public.agents a
join public.organizations o on o.slug = 'slug_da_organizacao'
where a.slug = 'rubi'
on conflict (agent_id, organization_id) do update
  set capabilities = excluded.capabilities,
      status = excluded.status,
      access_mode = excluded.access_mode,
      entitled_environments = excluded.entitled_environments;
```

Organização de QA (slug com `_qa`) pode usar `access_mode = 'internal'` e `entitled_environments = array['qa']`. Produção exige `contractual` e o ambiente `production` na lista. O array de capacidades é um subconjunto de `RUBI_CAPABILITIES` em `lib/rubi-execution/catalog.ts`.

A execução manual de `scripts/rubi-workspace-grants-standby.sql` pré-provisiona esses grants em `status = 'suspended'` (desligados por padrão) para `mundo_sabor_qa`, `hub_acai_qa`, `mundo_sabor` e `hub_acai`, preservando a regra das migrations sem grants automáticos. Para ativar ou suspender depois de configurar `GEMINI_API_KEY`:

```sql
-- Ativar em QA (Hub Açaí QA ou Mundo do Sabor QA) ou Produção (hub_acai / mundo_sabor):
update public.agent_organization_grants g
set status = 'active',
    updated_at = now()
from public.agents a, public.organizations o
where g.agent_id = a.id
  and g.organization_id = o.id
  and a.slug = 'rubi'
  and o.slug in ('hub_acai_qa', 'mundo_sabor_qa'); -- troque pelos slugs desejados
```

Para desligar uma organização sem perder histórico, altere `status = 'suspended'`.

`daily_token_budget` nulo usa `RUBI_DAILY_TOKEN_BUDGET`.

## Variáveis de ambiente

| Variável | Papel |
| --- | --- |
| `GEMINI_API_KEY` | Liga o Gemini. Sem ela, Groq ou OpenRouter podem responder texto, sem ferramentas. |
| `GEMINI_MODEL` | Padrão `gemini-2.5-flash`. |
| `GROQ_API_KEY` / `GROQ_MODEL` | Fallback só texto. |
| `OPENROUTER_API_KEY` / `OPENROUTER_MODEL` | Fallback só texto. |
| `RUBI_EXECUTION_KILL_SWITCH` | `1`, `true`, `on` ou `yes` desliga ferramentas em todas as organizações. |
| `RUBI_MAX_TOOL_STEPS` | Passos de ferramenta por mensagem. Padrão 4, entre 1 e 8. |
| `RUBI_TOOL_TIMEOUT_MS` | Tempo máximo da volta. Padrão 12000, entre 1000 e 30000. |
| `RUBI_DAILY_TOKEN_BUDGET` | Teto diário por organização quando o grant não define o seu. Padrão 20000. |

Nenhuma chave entra no código. A chave do Gemini não está na Vercel; sem ela o canal degrada para o contexto local.

## Como adicionar uma ferramenta

1. Inclua a capacidade em `RUBI_CAPABILITIES` e a ferramenta em `RUBI_TOOLS`, apontando para um `skillId` de `SKILL_CATALOG`.
2. O schema fica em `lib/rubi-execution/schema.ts`. `additionalProperties` permanece falso.
3. Implemente a leitura ou a prévia em `run-tool.ts` e no port. A escrita devolve prévia; a aplicação só entra em `applyConfirmed`.
4. Se a confirmação gravar algo, use uma RPC `security definer` que reconfere `auth.uid()`, membership e papel. Não use `createAdminClient`.
5. Operador não confirma `build_batch_settlement`. Essa regra está no TypeScript e no SQL.
6. Cubra allowlist, schema, escopo de organização, proposta, confirmação e auditoria em `tests/rubi-execution.test.ts`.

## Mapeamento

| Skill da Rubi | Ferramenta | Leitura ou proposta | Status |
| --- | --- | --- | --- |
| skill-torre-briefing | resumo_pendencias_ciclo | leitura | implementada |
| skill-dre-review | listar_lancamentos_sem_classificacao | leitura | implementada |
| skill-dre-review | sugerir_classificacao_lancamentos | proposta; na confirmação chama `save_dre_classification` | implementada |
| skill-ofx-intake | checar_importacao_ofx | leitura | implementada |
| skill-reconciliation-match | status_conciliacao | leitura | implementada |
| skill-reconciliation-audit | diagnosticar_conciliacao_bancaria | leitura, só contagens | implementada |
| skill-reconciliation-match | explicar_match_conciliacao | leitura, só códigos e sinal do valor | implementada |
| skill-reconciliation-match | preparar_lote_baixa | proposta; confirmação não escreve no ERP | implementada |
| skill-logistics-proof | listar_titulos_sem_comprovante | leitura | implementada |
| skill-logistics-proof | interpretar_pedido | leitura, só contagens | implementada |
| skill-logistics-proof | ocupacao_expedicao | leitura | implementada |
| skill-logistics-proof | auditar_chave_nfe | leitura do dígito | implementada |
| skill-logistics-proof | gerar_lista_cobranca_documentos | proposta; a lista fica no resultado da proposta | implementada |
| skill-identity-audit | ler_acessos_auditoria | leitura, sem e-mails | implementada |
| skill-jev-holding | — | conversa | pendente, extensão JEV |
| skill-holding-portfolio | — | conversa | pendente |

`explicar_match_conciliacao` roda o motor no servidor. O atalho do movimento selecionado no cliente continua local e não vai para o modelo.

## RS Guardião

O RS Guardião deixa de ser o agente de produto. A Rubi não depende do slug `rs-guardiao` nem dos grants dele. Nomes de capacidade que já existiam podem ser reutilizados como capacidades da Rubi.

Este PR não apaga `docs/AGENTE_RS_SKILL.md` nem o seed `rs-guardiao`. A limpeza visual e de dados fica para outro PR. O rótulo "Governança & RS Guardião" em `workspace-modal.tsx` também fica para essa limpeza.

## Histórico e handoff

Inventário dos PRs de Rubi, IA/LLM, JEV, skills, governança de agentes, MCP e RS Guardião. Nenhum PR aberto fica obsoleto por este: **não há item "pode ser fechado"**. Nada foi fechado.

O commit `455db6d` (2026-11-16, `feat(governance): agent control plane`) entrou em `main` sem PR. Criou `agents`, `agent_organization_grants`, `agent_action_proposals`, o seed `rs-guardiao` e duas propostas de exemplo. Este PR reutiliza as tabelas e registra o slug `rubi` sem remover esse seed.

| PR | Estado | Data | O que entregou | Arquivos-chave | Pendente ou substituído |
| --- | --- | --- | --- | --- | --- |
| [#22](https://github.com/symbeon-labs/rsbuild-finance-app/pull/22) | merged | 2026-11-08 | Identidade do Agente RS e a especificação Skill/MCP. | `docs/AGENTE_RS_SKILL.md`, torre de controle, workspace | O servidor MCP e a execução não foram construídos. A direção de produto passa a ser a Rubi. O documento permanece. |
| [#56](https://github.com/symbeon-labs/rsbuild-finance-app/pull/56) | merged | 2026-11-16 | Tirou o selo visual do RS Guardião em Agentes e IA. | `sidebar.tsx` | Só visual. O seed continuou. |
| [#102](https://github.com/symbeon-labs/rsbuild-finance-app/pull/102) | merged | 2026-11-18 | Catálogo institucional. Um núcleo ainda se chama Governança e RS Guardião. | `workspace-modal.tsx` | Rótulo residual para o PR de limpeza. |
| [#108](https://github.com/symbeon-labs/rsbuild-finance-app/pull/108) | merged | 2026-11-18 | Separou a visão institucional do console técnico de Agentes e IA e restringiu a decisão de propostas. | rotas de agents e proposals, migration `20261120000001` | A execução não existia. A autoridade depois foi para `is_platform_administrator()`. |
| [#159](https://github.com/symbeon-labs/rsbuild-finance-app/pull/159) | merged | 2026-11-29 | Data Intake V1, AI Pet, feedback e guias. O pet é o ancestral visual da Rubi. | `ai-pet-button`, APIs de data intake | Execução fora de escopo. Este PR não mexe no intake. |
| [#161](https://github.com/symbeon-labs/rsbuild-finance-app/pull/161) | merged | 2026-11-26 | Intelligence Registry V1, credenciais cifradas e a governança controlada. Sem chamada de provedor. | `docs/CONTROLLED_AGENT_INTEGRATIONS_V1.md`, migrations `20261204000000` e `20261205000000` | Continua sem execução. Este PR não chama o registry. |
| [#162](https://github.com/symbeon-labs/rsbuild-finance-app/pull/162) | merged | 2026-11-26 | Camada de assignment. Conexões só em organização de QA. Sem execução. | migration `20261206000000` | O runtime da Rubi usa o grant legado, não o assignment. |
| [#163](https://github.com/symbeon-labs/rsbuild-finance-app/pull/163) | merged | 2026-11-26 | Promoveu o #162 para `main`. | os mesmos do #162 | Não é um desenho novo. |
| [#165](https://github.com/symbeon-labs/rsbuild-finance-app/pull/165) | merged | 2026-11-29 | pgTAP da governança de intelligence: registro global, QA, contrato de produção e cascata. | teste SQL da governança | Este PR segue esse estilo e não afrouxa essas regras. |
| [#169](https://github.com/symbeon-labs/rsbuild-finance-app/pull/169) | closed sem merge | 2026-11-30 | Sprites animadas do pet. | 18 spritesheets | Já substituído pelo #207 e já fechado. Não é "pode ser fechado". |
| [#185](https://github.com/symbeon-labs/rsbuild-finance-app/pull/185) | merged | 2026-11-29 | Torre executiva e RSBUILD Intelligence. Indicador oficial é determinístico; LLM só interpreta contexto autorizado. | `docs/architecture/RSBUILD_INTELLIGENCE_REPORTING_V1.md`, `docs/product/TORRE_CONTROLE_EXECUTIVA_V1.md` | Este PR devolve contagens e códigos, não texto financeiro cru. |
| [#200](https://github.com/symbeon-labs/rsbuild-finance-app/pull/200) | merged | 2026-11-30 | Rebase de UI P0/P1 depois do #207. Tocou o pet e os painéis de intelligence de passagem. | `ai-pet-button` e painéis | Não muda o contrato de IA. |
| [#206](https://github.com/symbeon-labs/rsbuild-finance-app/pull/206) | open | 2026-11-30 | Documenta o bypass de RBAC em `POST /api/reconciliation-decisions` (achado A-16). | docs de auditoria | **Permanece aberto.** Este PR não corrige e não chama essa rota. |
| [#207](https://github.com/symbeon-labs/rsbuild-finance-app/pull/207) | merged | 2026-11-30 | Movimento e o nome Rubi, no lugar do #169. | `tests/assistant-rubi.test.ts`, motion | Só visual. |
| [#210](https://github.com/symbeon-labs/rsbuild-finance-app/pull/210) | merged | 2026-11-30 | Avisos só no menu da Rubi. A tabela `pet_notifications` ficou. | drawer e painel de avisos | Não remontar o painel antigo. |
| [#211](https://github.com/symbeon-labs/rsbuild-finance-app/pull/211) | merged | 2026-11-30 | Rosto só com os olhos. | `assistant-motion.css`, `pet-sprite.tsx` | Visual. |
| [#213](https://github.com/symbeon-labs/rsbuild-finance-app/pull/213) | merged | 2026-12-01 | Expressões OLED, sinais de notificação e o shell de tablet. | motion e shell | Visual. A execução não estava aqui. |
| [#215](https://github.com/symbeon-labs/rsbuild-finance-app/pull/215) | merged | 2026-12-01 | Canal contextual, skills, rótulos JEV e LLM gratuito com fallback local. | `rubi-channel-drawer.tsx`, `app/api/rubi/assist/route.ts`, `lib/rubi-context.ts` | Só conversa. Este PR acrescenta execução e mantém o fallback. |
| [#217](https://github.com/symbeon-labs/rsbuild-finance-app/pull/217) | merged | 2026-12-01 | Restringe Skills e JEV a `neo.sh1w4@gmail.com` (`rubi_channel_restricted`). | `canAccessRubiAdvancedChannel`, API e UI | A allowlist permanece. |
| [#220](https://github.com/symbeon-labs/rsbuild-finance-app/pull/220) | merged | 2026-12-02 | Restringe o mapa da holding e o detalhe avançado da Rubi à identidade master. | `lib/rubi-context.ts`, drawer | Os portões permanecem. |
| [#233](https://github.com/symbeon-labs/rsbuild-finance-app/pull/233) | merged | 2026-12-11 | Explica o match do título para a Rubi no cliente, em `local_context`, sem enviar o movimento ao LLM. Commit `a77e080`. | rota assist, drawer, conciliação, `lib/rubi-context.ts` | A ferramenta `explicar_match_conciliacao` preserva a minimização: motor no servidor, só códigos. O atalho do movimento selecionado continua local. |

PRs abertos que não fazem parte deste handoff e não devem ser fechados por ele: #33, #104, #206 e #235.

## Relação com os Handoffs de acesso e de projetos

A execução de IA atravessa dois domínios que permanecem normativamente separados:

- **PR #237 — Handoff de níveis de acesso:** define identidade autenticada, autoridade de plataforma, membership, papéis organizacionais, concessões por projeto, viewer/contributor, enforcement e revogação. A capacidade da Rubi ou seu grant organizacional não concede a uma pessoa acesso ao projeto nem amplia o papel dessa pessoa.
- **PR #238 — Handoff do ambiente de gestão de projetos e governança:** define o plano institucional, o portfólio, o ciclo de desenvolvimento e a fronteira entre projetos RSBUILD e workspaces operacionais. A existência de uma tarefa ou projeto não autoriza a Rubi a ler dados do tenant.

Para qualquer ferramenta que opere sobre um projeto, devem coexistir e ser verificadas no servidor: (1) identidade e autorização da pessoa na sessão; (2) grant/capability ativo da Rubi para a organização e ambiente; (3) escopo de projeto/tenant permitido para aquela ferramenta; e (4) autorização humana específica quando houver proposta de escrita. A confirmação de uma proposta não deve transformar um grant de agente em permissão geral do usuário.

As três PRs #236, #237 e #238 permanecem independentes enquanto abertas. Este documento descreve o domínio de IA; não declara incorporadas as mudanças de acesso da #237 nem as definições institucionais da #238.
