import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import type { RubiWorkspaceContext } from "../lib/rubi-context";
import { RUBI_CAPABILITIES } from "../lib/rubi-execution/catalog";
import { CAPABILITY_REGISTRY, findCapability } from "../lib/rubi-execution/capability-registry";
import { auditBankReconciliation } from "../lib/rubi-execution/domain";
import { RUBI_SKILL_REGISTRY, findRubiSkill } from "../lib/rubi-execution/skill-registry";
import { RUBI_TOOL_REGISTRY } from "../lib/rubi-execution/tool-registry";
import { confirmRubiProposal, runRubiTurn, type RubiAuditRecord } from "../lib/rubi-execution/engine";
import { hashPayload } from "../lib/rubi-execution/fingerprint";
import { acceptedUsageTokens, evaluateOrgExecution, usageChunks, type RubiExecutionEnv, type RubiOrgGrant } from "../lib/rubi-execution/policy";
import type { RubiExecutionPort, StoredProposal, WritePreview } from "../lib/rubi-execution/port";
import { consultJevDecisor, type ProviderSpec } from "../lib/rubi-execution/providers";

const ORG = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const RECORD = "33333333-3333-4333-8333-333333333333";
const ROOT = process.cwd();

const ALL_MODULES = { finance: true, reconciliation: true, logistics: true, audit: true };

function env(overrides: Partial<RubiExecutionEnv> = {}): RubiExecutionEnv {
  return { globalKillSwitch: false, maxToolSteps: 4, timeoutMs: 12_000, dailyTokenBudget: 20_000, ...overrides };
}

function grant(capabilities: readonly string[] = RUBI_CAPABILITIES): RubiOrgGrant {
  return { status: "active", capabilities: [...capabilities], expiresAt: "2027-03-19T00:00:00Z", dailyTokenBudget: 200000, accessMode: "contractual", entitledEnvironments: ["qa", "production", "sandbox"] };
}

function context(overrides: Partial<RubiWorkspaceContext> = {}): RubiWorkspaceContext {
  return {
    organizationId: ORG,
    organizationSlug: "hub_acai",
    environment: "qa",
    companyName: "Hub",
    currentSection: "workspace",
    enabledModules: ALL_MODULES,
    userRole: "owner",
    userEmail: "neo.sh1w4@gmail.com",
    ...overrides
  };
}

function gemini(): ProviderSpec {
  return { provider: "gemini", apiKey: "test-key", model: "gemini-2.5-flash", supportsTools: true };
}

function preview(fingerprint = "fp-1"): WritePreview {
  return {
    fingerprint,
    summary: "Prévia pronta para confirmação.",
    preview: { itens: 1, escritaErp: false },
    payload: { items: [{ recordId: RECORD }] }
  };
}

function fakePort(overrides: Partial<RubiExecutionPort> = {}) {
  const calls: string[] = [];
  let stored: import("../lib/rubi-execution/port").StoredProposal | null = null;
  const mark = (name: string) => {
    calls.push(name);
  };
  const port: RubiExecutionPort = {
    organizationId: ORG,
    cycleSummary: async () => { mark("cycleSummary"); return { pendingRecords: 2, unclassified: 1, documentsPending: 0, proposalsPending: 0 }; },
    unclassified: async () => { mark("unclassified"); return { count: 1, truncated: false }; },
    ofxDuplicates: async () => { mark("ofxDuplicates"); return { duplicateKeys: 0, duplicateRecords: 0, truncated: false }; },
    reconciliationStatus: async () => { mark("reconciliationStatus"); return { pending: 1, reconciled: 0, ignored: 0 }; },
    reconciliationAudit: async () => {
      mark("reconciliationAudit");
      return { titlesConsidered: 4, movementsAvailable: 5, exact: 1, grouped: 1, partial: 1, ambiguous: 0, probable: 1, transfersSuggested: 1, transfersAmbiguous: 0, truncated: false };
    },
    explainMatch: async () => { mark("explainMatch"); return { found: true, status: "matched", confidence: "high", evidence: ["amount"], amountSign: "positive" }; },
    titlesMissingProof: async () => { mark("titlesMissingProof"); return { count: 1, risks: { alto: 1 }, truncated: false }; },
    parseOrder: async () => { mark("parseOrder"); return { items: 1, boxes: 2, confidence: "alta", unrecognized: 0 }; },
    fleet: async () => { mark("fleet"); return { totalBoxes: 10, capacity: 350, occupancyPercent: 3, saturated: false }; },
    nfeKey: async () => { mark("nfeKey"); return { valid: true }; },
    accessSummary: async () => { mark("accessSummary"); return { roles: { owner: 1 }, recentEventTypes: 2 }; },
    previewClassification: async () => { mark("previewClassification"); return preview(); },
    previewDocuments: async () => { mark("previewDocuments"); return preview(); },
    previewSettlement: async () => { mark("previewSettlement"); return preview("fp-lote"); },
    applyClassification: async () => { mark("applyClassification"); return { summary: "classificado", completed: true }; },
    applyDocuments: async () => { mark("applyDocuments"); return { summary: "lista registrada" }; },
    applySettlement: async () => { mark("applySettlement"); return { summary: "lote registrado", erpWrite: false }; },
    currentPreview: async () => { mark("currentPreview"); return preview("fp-lote"); },
    createProposal: async (input) => {
      mark("createProposal");
      stored = {
        id: "44444444-4444-4444-8444-444444444444",
        organizationId: ORG,
        toolName: input.toolName,
        capability: input.capability,
        status: "pending",
        args: input.args,
        payload: input.payload,
        inputFingerprint: input.fingerprint,
        payloadHash: input.payloadHash,
        approvalRoles: input.approvalRoles,
        expiresAt: input.expiresAt,
        requestedBy: input.requestedBy,
        executionResult: null
      };
      return { id: stored.id, reused: false };
    },
    loadProposal: async () => { mark("loadProposal"); return stored; },
    completeProposal: async () => { mark("completeProposal"); return { status: "executed", idempotent: false }; },
    tokensUsedToday: async () => { mark("tokensUsedToday"); return 0; },
    recordTokens: async () => { mark("recordTokens"); },
    ...overrides
  };
  return { port, calls };
}

function geminiFetch(parts: Array<Record<string, unknown>>, seen: Array<Record<string, unknown>> = []) {
  return async (_url: string | URL | Request, init?: RequestInit) => {
    seen.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
    return new Response(JSON.stringify({
      candidates: [{ content: { parts } }],
      usageMetadata: { totalTokenCount: 12 }
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
}

async function turn(input: {
  prompt?: string;
  call?: { name: string; args: Record<string, unknown> };
  text?: string;
  context?: RubiWorkspaceContext;
  role?: string;
  grant?: RubiOrgGrant | null;
  env?: RubiExecutionEnv;
  provider?: ProviderSpec | null;
  port?: Partial<RubiExecutionPort>;
  tokens?: number | "erro";
  fetchImpl?: typeof fetch;
}) {
  const audits: RubiAuditRecord[] = [];
  const bodies: Array<Record<string, unknown>> = [];
  const fake = fakePort(input.port);
  const fetchImpl = input.fetchImpl ?? geminiFetch(
    input.call
      ? [{ functionCall: { name: input.call.name, args: input.call.args } }]
      : [{ text: input.text ?? "Resposta local de teste." }],
    bodies
  );
  const result = await runRubiTurn({
    prompt: input.prompt ?? "resumo do ciclo",
    context: input.context ?? context(),
    session: { organizationId: ORG, userId: "55555555-5555-4555-8555-555555555555", role: input.role ?? "owner" },
    grant: input.grant === undefined ? grant() : input.grant,
    env: input.env ?? env(),
    provider: input.provider === undefined ? gemini() : input.provider,
    port: {
      ...fake.port,
      tokensUsedToday: async () => {
        if (input.tokens === "erro") throw new Error("leitura_limite");
        return input.tokens ?? 0;
      }
    },
    audit: (event) => { audits.push(event); },
    fetchImpl,
    system: "teste"
  });
  return { result, audits, bodies, calls: fake.calls };
}

test("ambiente ausente ou sem entitlement bloqueia execução; QA e sandbox exigem concessão explícita", () => {
  assert.equal(evaluateOrgExecution({ env: env(), grant: grant(), environment: null }).enabled, false);
  assert.equal(evaluateOrgExecution({ env: env(), grant: grant(), environment: "qa" }).enabled, true);
  assert.equal(evaluateOrgExecution({ env: env(), grant: grant(["reconcile_bank_statement"]), environment: "sandbox" }).enabled, true);
  assert.equal(evaluateOrgExecution({
    env: env(),
    grant: { ...grant(), entitledEnvironments: [] },
    environment: "qa"
  }).enabled, false);
  assert.equal(evaluateOrgExecution({
    env: env(),
    grant: { ...grant(), accessMode: "trial" },
    environment: "production"
  }).reason, "producao_exige_contrato");
});

test("Capability Registry possui chaves únicas e cobre o catálogo operacional", () => {
  assert.equal(new Set(CAPABILITY_REGISTRY.map((item) => item.key)).size, CAPABILITY_REGISTRY.length);
  for (const capability of RUBI_CAPABILITIES) assert.ok(findCapability(capability));
  assert.equal(new Set(RUBI_SKILL_REGISTRY.map((skill) => skill.id)).size, RUBI_SKILL_REGISTRY.length);
  for (const tool of RUBI_TOOL_REGISTRY) {
    assert.ok(findRubiSkill(tool.skillId), `tool ${tool.name} references a registered skill`);
    assert.ok(findCapability(tool.capability), `tool ${tool.name} references a registered capability`);
  }
});

test("ferramenta desconhecida é recusada e auditada sem chamar o port de dados", async () => {
  const { result, audits, calls } = await turn({ call: { name: "apagar_tudo", args: {} } });
  assert.equal(result.toolTrace[0]?.status, "rejeitada");
  assert.equal(audits.some((event) => event.eventType === "rubi.tool.rejected" && event.result === "desconhecida"), true);
  assert.deepEqual(calls.filter((name) => name !== "tokensUsedToday" && name !== "recordTokens"), []);
});

test("schema inválido não lê dados", async () => {
  const { audits, calls } = await turn({ call: { name: "resumo_pendencias_ciclo", args: { month: "2026-13" } } });
  assert.equal(audits.some((event) => event.eventType === "rubi.tool.rejected"), true);
  assert.equal(calls.includes("cycleSummary"), false);
});

test("organização divergente é recusada antes de qualquer leitura", async () => {
  const { audits, calls } = await turn({
    call: { name: "resumo_pendencias_ciclo", args: { month: "2026-06", organizationId: OTHER } }
  });
  assert.equal(audits.some((event) => event.result === "organizacao_divergente"), true);
  assert.equal(calls.includes("cycleSummary"), false);
});

test("organização igual à sessão é removida e a leitura segue", async () => {
  const { calls } = await turn({
    call: { name: "resumo_pendencias_ciclo", args: { month: "2026-06", organizationId: ORG } }
  });
  assert.equal(calls.includes("cycleSummary"), true);
});

test("escrita vira proposta e não aplica o efeito", async () => {
  const { result, calls } = await turn({
    call: { name: "preparar_lote_baixa", args: { month: "2026-06" } }
  });
  assert.equal(result.proposals[0]?.status, "pending");
  assert.equal(calls.includes("createProposal"), true);
  assert.equal(calls.includes("applySettlement"), false);
});

test("operador não confirma lote de baixa", async () => {
  const { port, calls } = fakePort();
  const proposal: StoredProposal = {
    id: "44444444-4444-4444-8444-444444444444",
    organizationId: ORG,
    toolName: "preparar_lote_baixa",
    capability: "build_batch_settlement",
    status: "pending",
    args: { month: "2026-06" },
    payload: {},
    inputFingerprint: "fp-lote",
    payloadHash: hashPayload({}),
    approvalRoles: ["owner", "admin", "operator"],
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    requestedBy: "55555555-5555-4555-8555-555555555555",
    executionResult: null
  };
  const result = await confirmRubiProposal({
    proposal,
    decision: "confirm",
    session: { organizationId: ORG, userId: proposal.requestedBy, role: "operator" },
    port,
    audit: () => undefined,
    env: env(),
    grant: grant(),
    environment: "qa"
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error, "papel_insuficiente");
  assert.equal(calls.includes("applySettlement"), false);
});

test("lista documental incompleta falha sem parecer executada", async () => {
  const { result, audits, calls } = await turn({
    call: { name: "gerar_lista_cobranca_documentos", args: { limit: 20 } },
    port: {
      previewDocuments: async () => {
        throw new Error("leitura_comprovantes_parcial");
      }
    }
  });
  assert.equal(result.toolTrace[0]?.status, "falhou");
  assert.equal(result.proposals.length, 0);
  assert.equal(audits.some((event) => event.eventType === "rubi.tool.read"), false);
  assert.equal(audits.some((event) => event.eventType === "rubi.tool.failed" && event.result === "leitura_parcial"), true);
  assert.equal(calls.includes("createProposal"), false);
});

test("confirmação de lista incompleta falha sem dizer que os dados mudaram", async () => {
  const { port, calls } = fakePort({
    currentPreview: async () => {
      throw new Error("leitura_comprovantes_parcial");
    }
  });
  const result = await confirmRubiProposal({
    proposal: {
      id: "44444444-4444-4444-8444-444444444444",
      organizationId: ORG,
      toolName: "gerar_lista_cobranca_documentos",
      capability: "gerar_lista_cobranca_documentos",
      status: "pending",
      args: { limit: 20 },
      payload: { items: [] },
      inputFingerprint: "fp-lista",
      payloadHash: hashPayload({ items: [] }),
      approvalRoles: ["owner", "admin", "operator"],
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      requestedBy: "66666666-6666-4666-8666-666666666666",
      executionResult: null
    },
    decision: "confirm",
    session: { organizationId: ORG, userId: ORG, role: "owner" },
    port,
    audit: () => undefined,
    env: env(),
    grant: grant(),
    environment: "qa"
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error, "execucao_falhou");
  assert.equal(calls.includes("applyDocuments"), false);
});

test("confirmação recusa quando a impressão dos dados mudou", async () => {
  const { port, calls } = fakePort({
    currentPreview: async () => ({ fingerprint: "fp-nova", summary: "mudou", preview: {}, payload: {} })
  });
  const result = await confirmRubiProposal({
    proposal: {
      id: "44444444-4444-4444-8444-444444444444",
      organizationId: ORG,
      toolName: "preparar_lote_baixa",
      capability: "build_batch_settlement",
      status: "pending",
      args: { month: "2026-06" },
      payload: {},
      inputFingerprint: "fp-lote",
      payloadHash: hashPayload({}),
      approvalRoles: ["owner", "admin"],
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      requestedBy: "66666666-6666-4666-8666-666666666666",
      executionResult: null
    },
    decision: "confirm",
    session: { organizationId: ORG, userId: ORG, role: "owner" },
    port,
    audit: () => undefined,
    env: env(),
    grant: grant(),
    environment: "qa"
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error, "dados_alterados");
  assert.equal(calls.includes("applySettlement"), false);
});

test("segunda confirmação de proposta já executada não aplica de novo", async () => {
  const { port, calls } = fakePort();
  const result = await confirmRubiProposal({
    proposal: {
      id: "44444444-4444-4444-8444-444444444444",
      organizationId: ORG,
      toolName: "preparar_lote_baixa",
      capability: "build_batch_settlement",
      status: "executed",
      args: { month: "2026-06" },
      payload: {},
      inputFingerprint: "fp-lote",
      payloadHash: hashPayload({}),
      approvalRoles: ["owner", "admin"],
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      requestedBy: "66666666-6666-4666-8666-666666666666",
      executionResult: { summary: "já feito" }
    },
    decision: "confirm",
    session: { organizationId: ORG, userId: ORG, role: "owner" },
    port,
    audit: () => undefined,
    env: env(),
    grant: grant(),
    environment: "qa"
  });
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.idempotent, true);
  assert.equal(calls.includes("applySettlement"), false);
});

test("aprovação de proposta sem efeito externo não é reportada como execução", async () => {
  const { port, calls } = fakePort();
  const audits: RubiAuditRecord[] = [];
  const result = await confirmRubiProposal({
    proposal: {
      id: "44444444-4444-4444-8444-444444444444",
      organizationId: ORG,
      toolName: "gerar_lista_cobranca_documentos",
      capability: "gerar_lista_cobranca_documentos",
      status: "pending",
      args: { limit: 10 },
      payload: { items: [{ recordId: RECORD }] },
      inputFingerprint: "fp-lote",
      payloadHash: hashPayload({ items: [{ recordId: RECORD }] }),
      approvalRoles: ["owner", "admin", "operator"],
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      requestedBy: "66666666-6666-4666-8666-666666666666",
      executionResult: null
    },
    decision: "confirm",
    session: { organizationId: ORG, userId: ORG, role: "owner" },
    port,
    audit: (event) => { audits.push(event); },
    env: env(),
    grant: grant(),
    environment: "qa"
  });
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.status, "approved");
  assert.equal(calls.includes("applyDocuments"), true);
  assert.equal(audits.some((event) => event.eventType === "rubi.tool.read"), false);
});

test("sessão sem organização verificada bloqueia tool calls sem tentar auditar", async () => {
  const { port, calls } = fakePort();
  const audits: RubiAuditRecord[] = [];
  const result = await runRubiTurn({
    prompt: "resuma os lançamentos",
    context: undefined,
    session: { organizationId: "", userId: "55555555-5555-4555-8555-555555555555", role: "viewer" },
    grant: null,
    env: env(),
    provider: gemini(),
    port,
    audit: (event) => { audits.push(event); },
    fetchImpl: geminiFetch([{ functionCall: { name: "resumo_pendencias_ciclo", args: { month: "2026-06" } } }]),
    system: "teste"
  });

  assert.equal(result.toolTrace[0]?.status, "bloqueada");
  assert.equal(result.mode, "llm");
  assert.equal(audits.length, 0);
  assert.equal(calls.some((name) => !["tokensUsedToday", "recordTokens"].includes(name)), false);
});

test("proposta de classificação aprovada sem aplicação não retorna sucesso idempotente", async () => {
  const { port, calls } = fakePort();
  const proposal: StoredProposal = {
    id: "44444444-4444-4444-8444-444444444444",
    organizationId: ORG,
    toolName: "sugerir_classificacao_lancamentos",
    capability: "sugerir_classificacao_lancamentos",
    status: "approved",
    args: { month: "2026-06" },
    payload: { items: [{ recordId: RECORD }] },
    inputFingerprint: "fp-1",
    payloadHash: hashPayload({ items: [{ recordId: RECORD }] }),
    approvalRoles: ["owner", "admin", "operator"],
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    requestedBy: "66666666-6666-4666-8666-666666666666",
    executionResult: { lifecycleState: "APPROVED", operationApplied: false }
  };
  const result = await confirmRubiProposal({
    proposal,
    decision: "confirm",
    session: { organizationId: ORG, userId: ORG, role: "owner" },
    port,
    audit: () => undefined,
    env: env(),
    grant: grant(),
    environment: "qa"
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error, "proposta_aprovada_sem_aplicacao");
  assert.equal(calls.includes("currentPreview"), false);
  assert.equal(calls.includes("applyClassification"), false);
});

test("rota mantém conciliação selecionada no caminho local antes do motor de tools", () => {
  const route = fs.readFileSync(path.join(ROOT, "app/api/rubi/assist/route.ts"), "utf8");
  const selectedGuard = route.indexOf("if (requested.selectedReconciliation)");
  const turnInvocation = route.indexOf("runRubiTurn({");
  assert.ok(selectedGuard >= 0 && turnInvocation > selectedGuard);
  assert.ok(route.slice(selectedGuard, turnInvocation).includes('executionEnabled: false'));
  assert.ok(route.slice(selectedGuard, turnInvocation).includes('toolTrace: []'));
});

test("interface diferencia aprovação de execução", () => {
  const channel = fs.readFileSync(path.join(ROOT, "app/components/ai/rubi-channel-drawer.tsx"), "utf8");
  assert.ok(channel.includes('"pending" | "approved" | "executed" | "rejected"'));
  assert.ok(channel.includes('data?.status === "approved" ? "approved" : "executed"'));
  assert.ok(channel.includes("Aprovada · sem execução"));
});

test("migration restringe o guard à Rubi e registra rejeição na mesma transação", () => {
  const migration = fs.readFileSync(path.join(ROOT, "supabase/migrations/20261218050000_rubi_capability_governance_v02.sql"), "utf8");
  const guard = migration.split("create or replace function public.rubi_validate_proposal_environment")[1]?.split("drop trigger if exists rubi_proposal_environment_guard")[0] ?? "";
  assert.ok(guard.includes("new.agent_id is distinct from v_rubi_agent_id"));
  const decline = migration.split("if p_decision = 'decline' then")[1]?.split("return jsonb_build_object('status', 'rejected'")[0] ?? "";
  assert.ok(decline.includes("'rubi.tool.rejected'"));
  assert.ok(decline.includes("insert into public.audit_events"));
});

test("auditoria redige chave e texto", async () => {
  const { audits } = await turn({
    call: { name: "auditar_chave_nfe", args: { chave: "1".repeat(44) } }
  });
  const requested = audits.find((event) => event.eventType === "rubi.tool.requested");
  assert.equal((requested?.params as { chave?: string }).chave, "[redigido]");
});

test("o laço para no máximo de passos", async () => {
  let fetches = 0;
  const fetchImpl: typeof fetch = async () => {
    fetches += 1;
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ functionCall: { name: "resumo_pendencias_ciclo", args: { month: "2026-06" } } }] } }],
      usageMetadata: { totalTokenCount: 3 }
    }), { status: 200 });
  };
  await turn({ env: env({ maxToolSteps: 2 }), fetchImpl });
  assert.equal(fetches, 2);
});

test("limite diário não chama o provedor", async () => {
  let fetches = 0;
  const fetchImpl: typeof fetch = async () => {
    fetches += 1;
    return new Response("{}", { status: 200 });
  };
  const { result } = await turn({ tokens: 20_000, fetchImpl });
  assert.equal(fetches, 0);
  assert.equal(result.executionReason, "limite_diario");
});

test("kill switch não declara ferramentas e não lê dados", async () => {
  const { bodies, calls } = await turn({ env: env({ globalKillSwitch: true }), text: "só texto" });
  assert.equal(JSON.stringify(bodies[0]).includes("functionDeclarations"), false);
  assert.equal(calls.includes("cycleSummary"), false);
});

test("sem chave a resposta fica local e o fetch não ocorre", async () => {
  let fetches = 0;
  const fetchImpl: typeof fetch = async () => {
    fetches += 1;
    return new Response("{}", { status: 200 });
  };
  const { result } = await turn({ provider: null, fetchImpl });
  assert.equal(fetches, 0);
  assert.equal(result.mode, "local_context");
  assert.equal(result.executionReason, "ia_nao_configurada");
});

test("nome de função fora da allowlist é recusado", async () => {
  const { audits } = await turn({ call: { name: "ferramenta_que_nao_existe", args: { month: "2026-06" } } });
  assert.equal(audits.some((event) => event.result === "desconhecida"), true);
});

test("módulo de logística desligado recusa a ferramenta correspondente", async () => {
  const { calls, result } = await turn({
    context: context({ enabledModules: { finance: true, reconciliation: true, logistics: false, audit: true } }),
    call: { name: "listar_titulos_sem_comprovante", args: {} }
  });
  assert.equal(result.toolTrace[0]?.status, "rejeitada");
  assert.equal(calls.includes("titlesMissingProof"), false);
});

test("holding sem o e-mail autorizado não oferece ferramentas", async () => {
  const { calls, result } = await turn({
    context: context({ organizationSlug: "rsbuild", userEmail: "outra.pessoa@example.com" }),
    call: { name: "resumo_pendencias_ciclo", args: { month: "2026-06" } }
  });
  assert.equal(result.toolTrace[0]?.status, "bloqueada");
  assert.equal(calls.includes("cycleSummary"), false);
});

test("movimento selecionado não sai para o provedor", async () => {
  let fetches = 0;
  const fetchImpl: typeof fetch = async () => {
    fetches += 1;
    return new Response("{}", { status: 200 });
  };
  const { result } = await turn({
    context: context({
      selectedReconciliation: {
        date: "2026-06-01",
        description: "PIX SECRETO NAO ENVIAR",
        amount: 10,
        direction: "entrada",
        bankName: "Banco"
      }
    }),
    fetchImpl
  });
  assert.equal(fetches, 0);
  assert.equal(result.mode, "local_context");
  assert.equal(result.reply.includes("PIX SECRETO NAO ENVIAR"), false);
});

test("JEV não chama rede", () => {
  const decision = consultJevDecisor({ state: { ciclo: "2026-06" }, questions: ["há bloqueio?"] });
  assert.deepEqual(decision, {
    ok: false,
    reason: "jev_not_configured",
    model: "jev-1.14.0",
    contract: "state+questions"
  });
});

test("confirmação não aplica payload diferente do que a impressão revisou", async () => {
  const reviewed = { pairs: [{ titleId: "a", recordId: "b" }] };
  const { port, calls } = fakePort({
    currentPreview: async () => ({ fingerprint: "fp-lote", summary: "outra prévia", preview: {}, payload: { pairs: [] } })
  });
  const result = await confirmRubiProposal({
    proposal: {
      id: "44444444-4444-4444-8444-444444444444",
      organizationId: ORG,
      toolName: "preparar_lote_baixa",
      capability: "build_batch_settlement",
      status: "pending",
      args: { month: "2026-06" },
      payload: reviewed,
      inputFingerprint: "fp-lote",
      payloadHash: hashPayload(reviewed),
      approvalRoles: ["owner", "admin"],
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      requestedBy: "66666666-6666-4666-8666-666666666666",
      executionResult: null
    },
    decision: "confirm",
    session: { organizationId: ORG, userId: ORG, role: "owner" },
    port,
    audit: () => undefined,
    env: env(),
    grant: grant(),
    environment: "qa"
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.error, "dados_alterados");
  assert.equal(calls.includes("applySettlement"), false);
});

test("confirmação aplica a prévia recalculada quando o hash coincide", async () => {
  const reviewed = { pairs: [{ titleId: "a", recordId: "b" }] };
  let applied: unknown;
  const { port } = fakePort({
    currentPreview: async () => ({ fingerprint: "fp-lote", summary: "igual", preview: {}, payload: reviewed }),
    applySettlement: async (payload) => {
      applied = payload;
      return { summary: "lote registrado", erpWrite: false };
    }
  });
  const result = await confirmRubiProposal({
    proposal: {
      id: "44444444-4444-4444-8444-444444444444",
      organizationId: ORG,
      toolName: "preparar_lote_baixa",
      capability: "build_batch_settlement",
      status: "pending",
      args: { month: "2026-06" },
      payload: reviewed,
      inputFingerprint: "fp-lote",
      payloadHash: hashPayload(reviewed),
      approvalRoles: ["owner", "admin"],
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      requestedBy: "66666666-6666-4666-8666-666666666666",
      executionResult: null
    },
    decision: "confirm",
    session: { organizationId: ORG, userId: ORG, role: "owner" },
    port,
    audit: () => undefined,
    env: env(),
    grant: grant(),
    environment: "qa"
  });
  assert.equal(result.ok, true);
  assert.deepEqual(applied, reviewed);
});

test("kill switch e grant suspenso impedem a confirmação", async () => {
  const { port, calls } = fakePort();
  const proposal: StoredProposal = {
    id: "44444444-4444-4444-8444-444444444444",
    organizationId: ORG,
    toolName: "preparar_lote_baixa",
    capability: "build_batch_settlement",
    status: "pending",
    args: { month: "2026-06" },
    payload: {},
    inputFingerprint: "fp-lote",
    payloadHash: hashPayload({}),
    approvalRoles: ["owner", "admin"],
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    requestedBy: "66666666-6666-4666-8666-666666666666",
    executionResult: null
  };
  const stopped = await confirmRubiProposal({
    proposal,
    decision: "confirm",
    session: { organizationId: ORG, userId: ORG, role: "owner" },
    port,
    audit: () => undefined,
    env: env({ globalKillSwitch: true }),
    grant: grant(),
    environment: "qa"
  });
  assert.equal(stopped.ok, false);
  if (!stopped.ok) assert.equal(stopped.error, "execucao_desligada");
  const declined = await confirmRubiProposal({
    proposal,
    decision: "decline",
    session: { organizationId: ORG, userId: ORG, role: "owner" },
    port,
    audit: () => undefined,
    env: env({ globalKillSwitch: true }),
    grant: grant(),
    environment: "qa"
  });
  assert.equal(declined.ok, true);
  assert.equal(calls.includes("applySettlement"), false);
  assert.equal(calls.includes("completeProposal"), true);
});

test("o medidor ignora tokens negativos e parte o uso acima de 8192", async () => {
  assert.equal(acceptedUsageTokens(-100), 0);
  assert.equal(acceptedUsageTokens(8193), 0);
  assert.equal(acceptedUsageTokens(12), 12);
  assert.deepEqual(usageChunks(8193), [8192, 1]);
  assert.deepEqual(usageChunks(12), [12]);
  assert.deepEqual(usageChunks(-1), []);
  let fetches = 0;
  const fetchImpl: typeof fetch = async () => {
    fetches += 1;
    return new Response("{}", { status: 200 });
  };
  const { result } = await turn({ tokens: "erro", fetchImpl });
  assert.equal(fetches, 0);
  assert.equal(result.executionReason, "limite_indisponivel");
});

test("falha do provedor não aparece como resposta do modelo", async () => {
  const fetchImpl: typeof fetch = async () => new Response("falhou", { status: 500 });
  const { result } = await turn({ fetchImpl, prompt: "como está o ciclo" });
  assert.equal(result.mode, "local_context");
  assert.equal(result.provider, "rubi-local");
  assert.equal(result.executionReason, "provedor_indisponivel");
});

test("port e rotas não usam service role, Omie nem a rota de decisão de conciliação", () => {
  const files = [
    "lib/rubi-execution/supabase-port.ts",
    "app/api/rubi/assist/route.ts",
    "app/api/rubi/proposals/[proposalId]/route.ts"
  ];
  const forbidden = /reconciliation-decisions|omie|createAdminClient|service_role|SUPABASE_SERVICE/i;
  for (const file of files) {
    const source = fs.readFileSync(path.join(ROOT, file), "utf8");
    assert.equal(forbidden.test(source), false, file);
  }
  const migration = fs.readFileSync(path.join(ROOT, "supabase/migrations/20261216000000_rubi_task_execution.sql"), "utf8");
  const auditFunction = migration.split("create or replace function public.record_rubi_tool_audit")[1]?.split("create or replace function public.record_rubi_llm_usage")[0] ?? "";
  assert.equal(auditFunction.includes("rubi.llm.usage"), false);
  assert.equal(auditFunction.includes("rubi.tool.executed"), false);
  assert.equal(migration.includes("proposta_divergente"), true);
  assert.equal(migration.includes("tokens_invalidos"), true);
});

test("diagnosticar_conciliacao_bancaria executa somente com módulo ativo e rejeita argumentos inválidos", async () => {
  const { calls, result } = await turn({
    context: context({ currentSection: "conciliacao" }),
    call: { name: "diagnosticar_conciliacao_bancaria", args: { month: "2026-11" } }
  });
  assert.equal(calls.includes("reconciliationAudit"), true);
  assert.equal(result.toolTrace[0]?.status, "executada");

  const blocked = await turn({
    context: context({ enabledModules: { finance: true, reconciliation: false, logistics: false, audit: true } }),
    call: { name: "diagnosticar_conciliacao_bancaria", args: { month: "2026-11" } }
  });
  assert.equal(blocked.calls.includes("reconciliationAudit"), false);
  assert.equal(blocked.result.toolTrace[0]?.status, "rejeitada");

  const invalidArgs = await turn({
    context: context({ currentSection: "conciliacao" }),
    call: { name: "diagnosticar_conciliacao_bancaria", args: { month: "novembro" } }
  });
  assert.equal(invalidArgs.calls.includes("reconciliationAudit"), false);
  assert.equal(invalidArgs.result.toolTrace[0]?.status, "rejeitada");
});

test("auditBankReconciliation agrega exatos, agrupados, transferências e descarta saldo já alocado sem vazar PII", () => {
  const summary = auditBankReconciliation({
    titles: [
      { id: "t1", direction: "receivable", counterparty: "Distribuidora Alfa Ltda", documentNumber: "1001", dueDate: "2026-11-10", amountMinor: 50_000, remainingMinor: 50_000 },
      { id: "t2", direction: "payable", counterparty: "Fornecedor Beta S/A", documentNumber: "2002", dueDate: "2026-11-12", amountMinor: 30_000, remainingMinor: 30_000 },
      { id: "t3", direction: "receivable", counterparty: "Cliente Gama Sem Saldo", documentNumber: "3003", dueDate: "2026-11-15", amountMinor: 40_000, remainingMinor: 40_000 }
    ],
    movements: [
      { id: "m1", transactionDate: "2026-11-10", description: "PIX DISTRIBUIDORA ALFA 12345678000199", amountMinor: 50_000, direction: "entrada", sourceRecordId: null, availableMinor: 50_000 },
      { id: "m2a", transactionDate: "2026-11-11", description: "TED FORNECEDOR BETA PARTE 1", amountMinor: 10_000, direction: "saída", sourceRecordId: null, availableMinor: 10_000 },
      { id: "m2b", transactionDate: "2026-11-12", description: "TED FORNECEDOR BETA PARTE 2", amountMinor: 20_000, direction: "saída", sourceRecordId: null, availableMinor: 20_000 },
      { id: "m3", transactionDate: "2026-11-15", description: "PIX CLIENTE GAMA JA BAIXADO", amountMinor: 40_000, direction: "entrada", sourceRecordId: null, availableMinor: 0 }
    ],
    records: [
      { id: "r1", date: "2026-11-18", description: "TRANSF ENTRE CONTAS PROPRIAS", amount: 250, direction: "saída", category: "Não classificado", source: "Supabase", status: "pendente", accountId: "acc-1", bankCode: "001", branchId: "1234" },
      { id: "r2", date: "2026-11-18", description: "TRANSF RECEBIDA MESMA TITULARIDADE", amount: 250, direction: "entrada", category: "Não classificado", source: "Supabase", status: "pendente", accountId: "acc-2", bankCode: "260", branchId: "0001" }
    ]
  });

  assert.deepEqual(summary, {
    titlesConsidered: 3,
    movementsAvailable: 3,
    exact: 1,
    grouped: 1,
    partial: 0,
    ambiguous: 0,
    probable: 0,
    transfersSuggested: 1,
    transfersAmbiguous: 0,
    truncated: false
  });
  const serialized = JSON.stringify(summary);
  assert.equal(/Alfa|Beta|Gama|12345678000199|PROPRIAS|TITULARIDADE/i.test(serialized), false);
});

test("script de grants standby pré-provisiona QA e produção em status suspended sem criar migration automática", () => {
  assert.equal(
    fs.existsSync(path.join(ROOT, "supabase/migrations/20261218000000_rubi_workspace_grants_standby.sql")),
    false
  );
  const standby = fs.readFileSync(
    path.join(ROOT, "scripts/rubi-workspace-grants-standby.sql"),
    "utf8"
  );
  const sqlBody = standby.replace(/^--.*$/gm, "");
  for (const slug of ["mundo_sabor_qa", "hub_acai_qa", "mundo_sabor", "hub_acai"]) {
    assert.equal(sqlBody.includes(`'${slug}'`), true, slug);
  }
  assert.equal(sqlBody.includes("'suspended'"), true);
  assert.equal(sqlBody.includes("'active'"), false);
  assert.equal(sqlBody.includes("on conflict (agent_id, organization_id) do nothing"), true);
  for (const cap of RUBI_CAPABILITIES) {
    assert.equal(sqlBody.includes(`"${cap}"`), true, cap);
  }
});
