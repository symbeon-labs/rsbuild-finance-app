import { buildLocalRubiAssistReply, type RubiWorkspaceContext } from "../rubi-context";
import type { RubiToolDefinition } from "./catalog";
import { findRubiTool } from "./tool-registry";
import { fingerprintParts, hashPayload, sha256 } from "./fingerprint";
import { canConfirmRubiWrite, canProposeRubiWrite, evaluateOrgExecution, type RubiExecutionEnv, type RubiOrgGrant } from "./policy";
import type { RubiExecutionPort, StoredProposal } from "./port";
import { generateProviderTurn, type ConversationTurn, type ProviderSpec, type ToolCall } from "./providers";
import { redactValue } from "./redact";
import { runRegisteredTool } from "./run-tool";
import { parseToolInput } from "./schema";
import { toolsVisibleForContext } from "./access";

export type RubiAuditKind = "rubi.tool.requested" | "rubi.tool.rejected" | "rubi.tool.confirmed" | "rubi.tool.read" | "rubi.tool.failed";

export interface RubiAuditRecord {
  organizationId: string;
  actorId: string;
  eventType: RubiAuditKind;
  tool: string;
  params: unknown;
  result: string;
}

export interface RubiProposalView {
  id: string;
  toolName: string;
  title: string;
  summary: string;
  previewLines: string[];
  status: "pending" | "executed" | "rejected";
}

export interface RubiTurnResult {
  mode: "llm" | "local_context" | "tools";
  provider: string | null;
  model: string | null;
  reply: string;
  executionEnabled: boolean;
  executionReason: string;
  aiConfigured: boolean;
  toolTrace: Array<{ name: string; status: string; summary: string }>;
  proposals: RubiProposalView[];
}

export interface RubiSession {
  organizationId: string;
  userId: string;
  role: string;
}

const PROPOSAL_TTL_MS = 24 * 60 * 60 * 1000;

export function outboundUserText(prompt: string): string {
  return prompt.trim();
}

export async function runRubiTurn(input: {
  prompt: string;
  context?: RubiWorkspaceContext;
  session: RubiSession;
  grant: RubiOrgGrant | null;
  env: RubiExecutionEnv;
  provider: ProviderSpec | null;
  port: RubiExecutionPort;
  audit: (event: RubiAuditRecord) => Promise<void> | void;
  fetchImpl?: typeof fetch;
  now?: Date;
  system: string;
}): Promise<RubiTurnResult> {
  const now = input.now ?? new Date();
  const local = buildLocalRubiAssistReply(input.prompt, input.context);
  const base = {
    executionEnabled: false,
    executionReason: "sem_provedor",
    aiConfigured: input.provider !== null,
    toolTrace: [] as RubiTurnResult["toolTrace"],
    proposals: [] as RubiProposalView[]
  };

  if (input.context?.selectedReconciliation) {
    return {
      ...base,
      mode: "local_context",
      provider: "rubi-local",
      model: null,
      reply: local.reply,
      executionReason: "dados_financeiros_locais"
    };
  }

  if (!input.provider) {
    return {
      ...base,
      mode: local.mode,
      provider: "rubi-local",
      model: null,
      reply: local.reply,
      executionReason: "ia_nao_configurada"
    };
  }

  const gate = evaluateOrgExecution({
    env: input.env,
    grant: input.grant,
    now,
    environment: input.context?.environment
  });
  const tools = gate.enabled ? toolsVisibleForContext(input.context, gate.capabilities) : [];
  const offerTools = gate.enabled && input.provider.supportsTools && tools.length > 0;
  let spent = 0;
  if (offerTools) {
    try {
      spent = await input.port.tokensUsedToday();
    } catch {
      return {
        ...base,
        mode: "local_context",
        provider: input.provider.provider,
        model: input.provider.model,
        reply: "Não foi possível verificar o limite diário da Rubi. A execução de ferramentas fica pausada até a leitura da auditoria voltar.",
        executionEnabled: true,
        executionReason: "limite_indisponivel",
        aiConfigured: true
      };
    }
  }
  if (offerTools && spent >= gate.dailyTokenBudget) {
    return {
      ...base,
      mode: "local_context",
      provider: input.provider.provider,
      model: input.provider.model,
      reply: "O limite diário de uso da Rubi nesta organização foi atingido. A execução de ferramentas fica pausada até o próximo dia.",
      executionEnabled: true,
      executionReason: "limite_diario",
      aiConfigured: true
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.env.timeoutMs);
  const turns: ConversationTurn[] = [{ role: "user", text: outboundUserText(input.prompt) }];
  const trace: RubiTurnResult["toolTrace"] = [];
  const proposals: RubiProposalView[] = [];
  let reply = "";
  let providerFailed = false;
  let steps = 0;

  try {
    while (steps < (offerTools ? input.env.maxToolSteps : 1)) {
      steps += 1;
      const generated = await generateProviderTurn({
        spec: input.provider,
        system: input.system,
        turns,
        tools: offerTools ? tools : [],
        signal: controller.signal,
        fetchImpl: input.fetchImpl
      });
      if (!generated) {
        providerFailed = true;
        break;
      }
      if (offerTools) {
        try {
          await input.port.recordTokens(generated.tokens);
        } catch {
          return {
            ...base,
            mode: "local_context",
            provider: "rubi-local",
            model: "local",
            reply: "Não foi possível registrar o uso da Rubi. A execução de ferramentas fica pausada.",
            executionEnabled: true,
            executionReason: "medidor_indisponivel",
            aiConfigured: true,
            toolTrace: trace,
            proposals
          };
        }
      }
      reply = generated.text || reply;
      if (generated.calls.length && !offerTools) {
        // A model can emit a tool call even when no verified workspace/grant is available.
        // Never route that call through handleCall: it would attempt tenant audit with an
        // empty organization id and could create misleading operational traces.
        for (const call of generated.calls) {
          trace.push({
            name: call.name,
            status: "bloqueada",
            summary: "Ferramenta bloqueada: não há autorização operacional verificada para esta sessão."
          });
        }
        break;
      }
      if (!generated.calls.length) break;
      turns.push({ role: "model", text: generated.text, calls: generated.calls });
      const results: Array<{ name: string; summary: string }> = [];
      for (const call of generated.calls) {
        const handled = await handleCall({
          call,
          tools,
          session: input.session,
          port: input.port,
          audit: input.audit,
          now,
          proposals
        });
        trace.push(handled.trace);
        results.push({ name: call.name, summary: handled.summary });
      }
      turns.push({ role: "user", results });
    }
  } finally {
    clearTimeout(timer);
  }

  if (providerFailed && !trace.length) {
    return {
      ...base,
      mode: "local_context",
      provider: "rubi-local",
      model: "local",
      reply: local.reply,
      executionEnabled: gate.enabled && input.provider.supportsTools,
      executionReason: "provedor_indisponivel",
      aiConfigured: true,
      toolTrace: trace,
      proposals
    };
  }

  if (!reply) {
    reply = trace.length
      ? trace.map((item) => item.summary).join("\n\n")
      : local.reply;
  }

  return {
    mode: trace.some((item) => item.status === "executada" || item.status === "proposta") ? "tools" : "llm",
    provider: input.provider.provider,
    model: input.provider.model,
    reply,
    executionEnabled: gate.enabled && input.provider.supportsTools,
    executionReason: !input.provider.supportsTools ? "provedor_somente_texto" : gate.reason,
    aiConfigured: true,
    toolTrace: trace,
    proposals
  };
}

async function handleCall(input: {
  call: ToolCall;
  tools: RubiToolDefinition[];
  session: RubiSession;
  port: RubiExecutionPort;
  audit: (event: RubiAuditRecord) => Promise<void> | void;
  now: Date;
  proposals: RubiProposalView[];
}): Promise<{ summary: string; trace: RubiTurnResult["toolTrace"][number] }> {
  const raw = isRecord(input.call.args) ? input.call.args : {};
  await emit(input, "rubi.tool.requested", input.call.name, raw, "pedida");
  const visible = input.tools.some((tool) => tool.name === input.call.name);
  const tool = findRubiTool(input.call.name);
  if (!tool || !visible) {
    await emit(input, "rubi.tool.rejected", input.call.name, raw, tool ? "fora_do_contexto" : "desconhecida");
    return { summary: "Ferramenta recusada.", trace: { name: input.call.name, status: "rejeitada", summary: "Essa ferramenta não está disponível neste contexto." } };
  }
  const scoped = rejectForeignOrganization(raw, input.session.organizationId);
  if (!scoped.ok) {
    await emit(input, "rubi.tool.rejected", tool.name, raw, "organizacao_divergente");
    return { summary: "Organização recusada.", trace: { name: tool.name, status: "rejeitada", summary: "A ferramenta só consulta a organização da sessão." } };
  }
  const parsed = parseToolInput(tool.schema, scoped.args);
  if (!parsed.ok) {
    await emit(input, "rubi.tool.rejected", tool.name, scoped.args, parsed.error);
    return { summary: "Entrada inválida.", trace: { name: tool.name, status: "rejeitada", summary: "Os parâmetros da ferramenta não passaram na validação." } };
  }
  try {
    const result = await runRegisteredTool(tool.name, parsed.data, input.port);
    if (tool.risk === "read" || !result.preview) {
      await emit(input, "rubi.tool.read", tool.name, parsed.data, "leitura");
      return { summary: result.summary, trace: { name: tool.name, status: "executada", summary: result.summary } };
    }
    if (!canProposeRubiWrite(input.session.role)) {
      await emit(input, "rubi.tool.rejected", tool.name, parsed.data, "papel_insuficiente");
      return { summary: "Proposta recusada.", trace: { name: tool.name, status: "rejeitada", summary: "Este papel não pode propor essa escrita." } };
    }
    const preview = result.preview;
    const payloadHash = hashPayload(preview.payload);
    const idempotencyKey = sha256([input.session.organizationId, tool.name, preview.fingerprint, payloadHash, JSON.stringify(parsed.data)].join("|"));
    const created = await input.port.createProposal({
      toolName: tool.name,
      capability: tool.capability,
      title: proposalTitle(tool.name),
      summary: preview.summary,
      args: parsed.data,
      payload: preview.payload,
      preview: preview.preview,
      fingerprint: preview.fingerprint,
      payloadHash,
      idempotencyKey,
      approvalRoles: tool.approvalRoles,
      requestedBy: input.session.userId,
      expiresAt: new Date(input.now.getTime() + PROPOSAL_TTL_MS).toISOString()
    });
    const stored = await input.port.loadProposal(created.id);
    if (!stored
      || stored.toolName !== tool.name
      || stored.status !== "pending"
      || stored.inputFingerprint !== preview.fingerprint
      || stored.payloadHash !== payloadHash
      || hashPayload(stored.payload) !== payloadHash) {
      throw new Error("proposta_divergente");
    }
    input.proposals.push({
      id: stored.id,
      toolName: tool.name,
      title: proposalTitle(tool.name),
      summary: preview.summary,
      previewLines: previewLines(preview.preview),
      status: "pending"
    });
    return { summary: preview.summary, trace: { name: tool.name, status: "proposta", summary: preview.summary } };
  } catch (error) {
    const partial = error instanceof Error && error.message === "leitura_comprovantes_parcial";
    const summary = partial
      ? "A leitura de comprovantes atingiu o limite. Nenhuma lista foi preparada."
      : "Não foi possível concluir a ferramenta.";
    await emit(input, "rubi.tool.failed", tool.name, parsed.data, partial ? "leitura_parcial" : "falha");
    return { summary, trace: { name: tool.name, status: "falhou", summary } };
  }
}

export async function confirmRubiProposal(input: {
  proposal: StoredProposal;
  decision: "confirm" | "decline";
  session: RubiSession;
  port: RubiExecutionPort;
  audit: (event: RubiAuditRecord) => Promise<void> | void;
  env: RubiExecutionEnv;
  grant: RubiOrgGrant | null;
  environment?: "production" | "qa" | "sandbox" | null;
  now?: Date;
}): Promise<{ ok: true; status: string; summary: string; idempotent: boolean } | { ok: false; error: string }> {
  const now = input.now ?? new Date();
  const tool = findRubiTool(input.proposal.toolName);
  if (input.proposal.organizationId !== input.session.organizationId) {
    await input.audit(eventOf(input.session, "rubi.tool.rejected", input.proposal.toolName, {}, "organizacao_divergente"));
    return { ok: false, error: "organizacao_divergente" };
  }
  if (!tool || tool.risk !== "write") {
    await input.audit(eventOf(input.session, "rubi.tool.rejected", input.proposal.toolName, {}, "ferramenta_invalida"));
    return { ok: false, error: "ferramenta_invalida" };
  }
  if (!canConfirmRubiWrite(input.session.role, tool)) {
    await input.audit(eventOf(input.session, "rubi.tool.rejected", tool.name, {}, "papel_insuficiente"));
    return { ok: false, error: "papel_insuficiente" };
  }
  if (input.decision === "confirm" && input.proposal.requestedBy && input.proposal.requestedBy === input.session.userId) {
    await input.audit(eventOf(input.session, "rubi.tool.rejected", tool.name, {}, "auto_confirmacao"));
    return { ok: false, error: "auto_confirmacao_nao_permitida" };
  }
  if (input.proposal.status === "approved") {
    if (tool.name === "sugerir_classificacao_lancamentos") {
      return { ok: false, error: "proposta_aprovada_sem_aplicacao" };
    }
    return {
      ok: true,
      status: "approved",
      summary: "Esta proposta já foi aprovada; nenhum efeito externo foi confirmado.",
      idempotent: true
    };
  }
  if (input.proposal.status === "executed") {
    return {
      ok: true,
      status: "executed",
      summary: "Esta proposta já foi executada.",
      idempotent: true
    };
  }
  if (input.proposal.status !== "pending") {
    return { ok: false, error: "proposta_encerrada" };
  }
  if (input.proposal.expiresAt && Date.parse(input.proposal.expiresAt) <= now.getTime()) {
    await input.audit(eventOf(input.session, "rubi.tool.rejected", tool.name, {}, "expirada"));
    return { ok: false, error: "proposta_expirada" };
  }
  if (input.decision === "confirm") {
    const gate = evaluateOrgExecution({
      env: input.env,
      grant: input.grant,
      now,
      environment: input.environment
    });
    if (!gate.enabled || !gate.capabilities.includes(tool.capability)) {
      await input.audit(eventOf(input.session, "rubi.tool.rejected", tool.name, {}, "execucao_desligada"));
      return { ok: false, error: "execucao_desligada" };
    }
  }
  if (input.decision === "decline") {
    await input.port.completeProposal({
      id: input.proposal.id,
      decision: "decline",
      fingerprint: input.proposal.inputFingerprint,
      payloadHash: input.proposal.payloadHash,
      result: { declined: true },
      actorId: input.session.userId
    });
    // The rejection event is written by complete_rubi_action_proposal in the same
    // database transaction as the status change. Do not emit a second client event.
    return { ok: true, status: "rejected", summary: "Proposta recusada. Nada foi gravado.", idempotent: false };
  }
  let fresh: Awaited<ReturnType<RubiExecutionPort["currentPreview"]>>;
  try {
    fresh = await input.port.currentPreview(tool.name, input.proposal.args, input.proposal.payload);
  } catch {
    await input.audit(eventOf(input.session, "rubi.tool.failed", tool.name, {}, "execucao_falhou"));
    return { ok: false, error: "execucao_falhou" };
  }
  const freshHash = hashPayload(fresh.payload);
  if (fresh.fingerprint !== input.proposal.inputFingerprint || freshHash !== input.proposal.payloadHash || freshHash !== hashPayload(input.proposal.payload)) {
    await input.audit(eventOf(input.session, "rubi.tool.failed", tool.name, {}, "dados_alterados"));
    return { ok: false, error: "dados_alterados" };
  }
  await input.audit(eventOf(input.session, "rubi.tool.confirmed", tool.name, {}, input.proposal.id));
  try {
    const applied = await applyConfirmed(tool.name, fresh, input.proposal, input.port);
    if (applied.completed) {
      return { ok: true, status: "executed", summary: applied.summary, idempotent: false };
    }
    const completed = await input.port.completeProposal({
      id: input.proposal.id,
      decision: "confirm",
      fingerprint: fresh.fingerprint,
      payloadHash: freshHash,
      result: { summary: applied.summary, erpWrite: false, lifecycleState: "APPROVED", operationApplied: false },
      actorId: input.session.userId
    });
    return {
      ok: true,
      status: "approved",
      summary: `${applied.summary} A proposta foi aprovada, mas nenhum efeito externo foi realizado.`,
      idempotent: completed.idempotent
    };
  } catch {
    await input.audit(eventOf(input.session, "rubi.tool.failed", tool.name, {}, "execucao_falhou"));
    return { ok: false, error: "execucao_falhou" };
  }
}

async function applyConfirmed(
  toolName: string,
  fresh: { fingerprint: string; payload: unknown },
  proposal: { id: string; payloadHash: string },
  port: RubiExecutionPort
): Promise<{ summary: string; completed?: boolean }> {
  if (toolName === "sugerir_classificacao_lancamentos") {
    return port.applyClassification({
      proposalId: proposal.id,
      fingerprint: fresh.fingerprint,
      payloadHash: proposal.payloadHash
    });
  }
  if (toolName === "gerar_lista_cobranca_documentos") return port.applyDocuments(fresh.payload);
  if (toolName === "preparar_lote_baixa") return port.applySettlement(fresh.payload);
  throw new Error("escrita_desconhecida");
}

function rejectForeignOrganization(
  args: Record<string, unknown>,
  organizationId: string
): { ok: true; args: Record<string, unknown> } | { ok: false } {
  if (!Object.prototype.hasOwnProperty.call(args, "organizationId")) return { ok: true, args };
  if (args.organizationId !== organizationId) return { ok: false };
  const rest = { ...args };
  delete rest.organizationId;
  return { ok: true, args: rest };
}

function proposalTitle(toolName: string): string {
  if (toolName === "sugerir_classificacao_lancamentos") return "Proposta de classificação";
  if (toolName === "gerar_lista_cobranca_documentos") return "Lista de cobrança de documentos";
  if (toolName === "preparar_lote_baixa") return "Lote de baixa preparado";
  return "Proposta da Rubi";
}

function previewLines(preview: Record<string, unknown>): string[] {
  return Object.entries(preview).slice(0, 6).map(([key, value]) => `${key}: ${typeof value === "object" ? JSON.stringify(value) : String(value)}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function eventOf(session: RubiSession, eventType: RubiAuditKind, tool: string, params: unknown, result: string): RubiAuditRecord {
  return {
    organizationId: session.organizationId,
    actorId: session.userId,
    eventType,
    tool,
    params: redactValue(params),
    result
  };
}

async function emit(
  input: { session: RubiSession; audit: (event: RubiAuditRecord) => Promise<void> | void },
  eventType: RubiAuditKind,
  tool: string,
  params: unknown,
  result: string
) {
  await input.audit(eventOf(input.session, eventType, tool, params, result));
}

/**
 * Lote 5: chave global de env nunca resolve provedor de tenant. Mantido
 * como função para compatibilidade, sempre fail-closed (null); o provedor
 * vem só do cofre da organização (resolveOrgAgentProvider).
 */
export function providerFromProcess(_env: Record<string, string | undefined>): ProviderSpec | null {
  return null;
}

export function safeAuditParams(params: unknown): unknown {
  return redactValue(params);
}

export function proposalIdempotencyKey(organizationId: string, toolName: string, fingerprint: string): string {
  return fingerprintParts([organizationId, toolName, fingerprint]);
}
