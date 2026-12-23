/**
 * Núcleo único do despertar da Rubi mãe — manual e cron chamam exatamente
 * isto: fato determinístico → Decisão → Conversa (só redação) → proposta
 * aprovável dedupe. Nada executa; confiança baixa vira revisão humana;
 * fato igual ao último despertar não gasta inteligência.
 */
import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { createClient } from "@/lib/supabase/server";
import { resolveOrgConversationCredential, resolveOrgJevCredential } from "@/lib/agent-api-credentials-store";
import { JEV_AGENT_SLUG, JEV_MODEL } from "@/lib/rubi-execution/jev-decisor";
import {
  consultJevGovernance,
  evaluateJevGovernanceGate,
  type DeterministicGovernanceSummary,
  type JevGovernanceGate,
  type JevGovernanceProposal
} from "@/lib/rubi-execution/jev-governance";
import { buildMotherProposalDraft, canonicalJson, MOTHER_DECISION_CONTEXT, type DecisionFlowContext } from "@/lib/rubi-execution/mother-proposal";
import { redactMotherProposalSummary } from "@/lib/rubi-execution/mother-conversation";
import { decideMotherWake, type LastMotherWake, type MotherWakeOutcome } from "@/lib/rubi-execution/mother-wake";

const MAX_GOVERNANCE_ROWS = 1000;
type Admin = ReturnType<typeof createAdminClient>;
type UserClient = Awaited<ReturnType<typeof createClient>>;
type CountResult = { count: number | null; error: unknown };

function countValue(result: CountResult): number | null {
  if (result.error || typeof result.count !== "number") return null;
  return result.count;
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function relationRecord(value: unknown): Record<string, unknown> | null {
  if (Array.isArray(value)) return isRecord(value[0]) ? value[0] : null;
  return isRecord(value) ? value : null;
}
function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((i): i is string => typeof i === "string") : [];
}

export interface MotherWakeResult {
  ok: boolean;
  origin: "manual" | "cron";
  outcome: MotherWakeOutcome;
  proposal: JevGovernanceProposal | null;
  proposalRecord: {
    id: string; created: boolean; reused: boolean; status: string;
    title: string; summary: string; expiresAt: string; nextStep: string;
    redactedByConversation: boolean;
  } | null;
  reason: string | null;
  deterministic: DeterministicGovernanceSummary | null;
  consultedIntelligences: boolean;
}

async function auditWake(admin: Admin, organizationId: string, metadata: Record<string, unknown>) {
  const { error } = await admin.from("audit_events").insert({
    organization_id: organizationId,
    actor_id: null,
    event_type: "rubi.mother.wake",
    entity_type: "rubi_mother",
    entity_id: "decisao_governanca_mae",
    metadata,
    actor_kind: metadata.origin === "cron" ? "system" : "agent"
  });
  return !error;
}

export async function loadLastMotherWake(admin: Admin, organizationId: string): Promise<LastMotherWake | null> {
  const { data, error } = await admin
    .from("audit_events")
    .select("occurred_at, metadata")
    .eq("organization_id", organizationId)
    .eq("event_type", "rubi.mother.wake")
    .order("occurred_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data) return null;
  const meta = isRecord(data.metadata) ? data.metadata : {};
  return {
    fingerprint: typeof meta.deterministicFingerprint === "string" ? meta.deterministicFingerprint : null,
    outcome: typeof meta.outcome === "string" ? meta.outcome : null,
    proposalId: typeof meta.proposalId === "string" ? meta.proposalId : null,
    occurredAt: typeof data.occurred_at === "string" ? data.occurred_at : null
  };
}

export async function runMotherDecisionFlow(input: {
  origin: "manual" | "cron";
  /** Cliente da sessão no manual (RPC autenticada); ausente no cron. */
  userClient?: UserClient;
  now?: Date;
  /**
   * Contexto reutilizável por organização (mãe hoje; filho QA depois).
   * Nesta fatia só a mãe está habilitada — outro contexto recusa fechado,
   * sem consultar inteligência nem criar proposta.
   */
  context?: DecisionFlowContext;
}): Promise<MotherWakeResult> {
  const context = input.context ?? MOTHER_DECISION_CONTEXT;
  if (context.contextId !== "mae" || context.organizationSlug !== "rsbuild" || context.environment !== "production") {
    return {
      ok: false, origin: input.origin, outcome: "rejected", proposal: null,
      proposalRecord: null, reason: "contexto_nao_habilitado", deterministic: null,
      consultedIntelligences: false
    };
  }
  const now = input.now ?? new Date();
  const base = { origin: input.origin, proposal: null, proposalRecord: null, consultedIntelligences: false } as const;
  let admin: Admin;
  try { admin = createAdminClient(); } catch {
    return { ...base, ok: false, outcome: "rejected", reason: "governance_unavailable", deterministic: null };
  }

  const { data: organization, error: organizationError } = await admin
    .from("organizations").select("id, slug, execution_environment").eq("slug", context.organizationSlug).maybeSingle();
  if (organizationError || !organization) {
    return { ...base, ok: false, outcome: "rejected", reason: "mother_organization_unavailable", deterministic: null };
  }

  const [grantResult, assignmentResult, credentialResult] = await Promise.all([
    admin.from("agent_organization_grants")
      .select("status, access_mode, entitled_environments, capabilities, expires_at, agents!inner(slug, status)")
      .eq("organization_id", organization.id).eq("agents.slug", "rubi").maybeSingle(),
    admin.from("intelligence_assignments")
      .select("status, access_mode, environments, expires_at, intelligence_registry!inner(intelligence_type, provider, model, status)")
      .eq("organization_id", organization.id).eq("status", "active").eq("access_mode", "contractual")
      .contains("environments", ["production"])
      .eq("intelligence_registry.intelligence_type", "decision_engine")
      .eq("intelligence_registry.model", JEV_MODEL)
      .eq("intelligence_registry.status", "registered")
      .in("intelligence_registry.provider", ["jev", "custom"]).limit(5),
    admin.from("organization_agent_api_credentials")
      .select("provider, model, status")
      .eq("organization_id", organization.id).eq("agent_slug", JEV_AGENT_SLUG).maybeSingle()
  ]);
  if (grantResult.error || assignmentResult.error || credentialResult.error) {
    return { ...base, ok: false, outcome: "rejected", reason: "governance_unavailable", deterministic: null };
  }

  const grantRow = grantResult.data as Record<string, unknown> | null;
  const agentRelation = relationRecord(grantRow?.agents);
  const assignmentRows = (assignmentResult.data ?? []) as Array<Record<string, unknown>>;
  const assignmentRow = assignmentRows.find((row) => {
    const exp = typeof row.expires_at === "string" ? Date.parse(row.expires_at) : null;
    return exp === null || (Number.isFinite(exp) && exp > now.getTime());
  }) ?? assignmentRows[0] ?? null;
  const credentialRow = credentialResult.data as Record<string, unknown> | null;
  const gate: JevGovernanceGate = {
    organizationSlug: organization.slug,
    environment: organization.execution_environment,
    grant: grantRow && agentRelation?.status === "active" ? {
      status: typeof grantRow.status === "string" ? grantRow.status : null,
      accessMode: typeof grantRow.access_mode === "string" ? grantRow.access_mode : null,
      entitledEnvironments: stringArray(grantRow.entitled_environments),
      capabilities: stringArray(grantRow.capabilities),
      expiresAt: typeof grantRow.expires_at === "string" ? grantRow.expires_at : null
    } : null,
    assignment: assignmentRow ? {
      status: typeof assignmentRow.status === "string" ? assignmentRow.status : null,
      accessMode: typeof assignmentRow.access_mode === "string" ? assignmentRow.access_mode : null,
      environments: stringArray(assignmentRow.environments),
      expiresAt: typeof assignmentRow.expires_at === "string" ? assignmentRow.expires_at : null
    } : null,
    credentialVerified: Boolean(credentialRow && credentialRow.provider === "jev" && credentialRow.model === JEV_MODEL && credentialRow.status === "verified"),
    now
  };
  const gateReason = evaluateJevGovernanceGate(gate);
  if (gateReason) {
    await auditWake(admin, organization.id, { origin: input.origin, outcome: "rejected", reason: gateReason, executes: false });
    return { ...base, ok: false, outcome: "rejected", reason: gateReason, deterministic: null };
  }

  const deterministic = await loadGovernanceSummary(admin, now).catch(() => null);
  if (!deterministic) {
    await auditWake(admin, organization.id, { origin: input.origin, outcome: "rejected", reason: "diagnostico_indisponivel", executes: false });
    return { ...base, ok: false, outcome: "rejected", reason: "diagnostico_indisponivel", deterministic: null };
  }

  // Proposta pendente equivalente ao fato atual? (qualquer ação da mãe cujo
  // payload carrega o mesmo resumo determinístico)
  const { data: pendingMother } = await admin
    .from("agent_action_proposals")
    .select("id, title, summary, status, expires_at, payload")
    .eq("organization_id", organization.id)
    .eq("tool_name", context.toolName)
    .eq("status", "pending")
    .order("requested_at", { ascending: false })
    .limit(20);
  const pendingEquivalent = (pendingMother ?? []).find((row) => {
    const payload = isRecord(row.payload) ? row.payload : {};
    return canonicalJson(payload.deterministic) === canonicalJson(deterministic);
  }) ?? null;

  const lastWake = await loadLastMotherWake(admin, organization.id);
  const wake = decideMotherWake({ summary: deterministic, lastWake, hasPendingEquivalent: Boolean(pendingEquivalent) });

  if (!wake.consultIntelligences) {
    const outcome = wake.outcome === "no_actionable_signal" ? "no_actionable_signal" : "no_change";
    await auditWake(admin, organization.id, {
      origin: input.origin, outcome, deterministicFingerprint: wake.fingerprint,
      proposalId: pendingEquivalent?.id ?? lastWake?.proposalId ?? null,
      consultedIntelligences: false, executes: false
    });
    return {
      ...base, ok: true, outcome, reason: null, deterministic,
      proposalRecord: pendingEquivalent ? {
        id: String(pendingEquivalent.id), created: false, reused: true,
        status: String(pendingEquivalent.status), title: String(pendingEquivalent.title),
        summary: String(pendingEquivalent.summary ?? ""),
        expiresAt: String(pendingEquivalent.expires_at ?? ""),
        nextStep: "agents-proposals", redactedByConversation: false
      } : null
    };
  }

  // Auditoria antes da rede: sem registrar, inteligência não é chamada.
  const requested = input.userClient
    ? await input.userClient.rpc("record_rubi_tool_audit", {
        p_organization_id: organization.id, p_event_type: "rubi.tool.requested",
        p_tool_name: "jev_governanca_mae",
        p_metadata: { deterministic, origin: input.origin, executes: false }
      })
    : { error: (await auditWake(admin, organization.id, {
        origin: input.origin, outcome: "requested", deterministicFingerprint: wake.fingerprint, executes: false
      })) ? null : new Error("audit") };
  if (requested.error) {
    return { ...base, ok: false, outcome: "rejected", reason: "auditoria_indisponivel", deterministic };
  }

  const credential = await resolveOrgJevCredential(organization.id);
  const decision = await consultJevGovernance({
    apiKey: credential?.apiKey ?? "", gate, summary: deterministic,
    signal: AbortSignal.timeout(15_000)
  });
  if (!decision.ok) {
    await auditWake(admin, organization.id, {
      origin: input.origin, outcome: "rejected", reason: decision.reason,
      deterministicFingerprint: wake.fingerprint, consultedIntelligences: true, executes: false
    });
    return { ...base, ok: false, outcome: "rejected", reason: decision.reason, deterministic, consultedIntelligences: true };
  }

  const draft = buildMotherProposalDraft({ candidate: decision.proposal, deterministic, now, context });
  const { data: existing } = await admin
    .from("agent_action_proposals").select("id")
    .eq("organization_id", organization.id)
    .eq("idempotency_key", draft.idempotencyKey).eq("status", "pending").maybeSingle();

  let summary = draft.summary;
  let redactedByConversation = false;
  if (!existing) {
    const conversation = await resolveOrgConversationCredential(organization.id).catch(() => null);
    const redacted = await redactMotherProposalSummary({
      spec: conversation, candidate: decision.proposal, deterministic,
      fallback: draft.summary, signal: AbortSignal.timeout(12_000)
    });
    summary = redacted.summary;
    redactedByConversation = redacted.redactedByConversation;
  }

  const rpcArgs = {
    p_organization_id: organization.id, p_action: draft.action, p_capability: draft.capability,
    p_title: draft.title, p_summary: summary,
    p_payload: { ...draft.payload, redactedByConversation, origin: input.origin },
    p_preview: draft.preview, p_idempotency_key: draft.idempotencyKey,
    p_payload_hash: draft.payloadHash, p_input_fingerprint: draft.inputFingerprint,
    p_expires_at: draft.expiresAt
  };
  const { data: record, error: recordError } = input.userClient
    ? await input.userClient.rpc("create_rubi_mother_decision_proposal", rpcArgs)
    : await admin.rpc("create_rubi_mother_decision_proposal_system", rpcArgs);

  if (recordError || !record) {
    await auditWake(admin, organization.id, {
      origin: input.origin, outcome: "rejected", reason: "proposta_indisponivel",
      deterministicFingerprint: wake.fingerprint, consultedIntelligences: true, executes: false
    });
    return { ...base, ok: false, outcome: "rejected", reason: "proposta_indisponivel", deterministic, proposal: decision.proposal, consultedIntelligences: true };
  }

  const proposalRecord = {
    id: String(record.proposalId), created: record.created === true, reused: record.reused === true,
    status: String(record.status ?? "pending"), title: String(record.title ?? draft.title),
    summary: String(record.summary ?? summary),
    expiresAt: typeof record.expiresAt === "string" ? record.expiresAt : draft.expiresAt,
    nextStep: draft.nextStep, redactedByConversation
  };
  const outcome: MotherWakeOutcome = proposalRecord.created ? "proposal_created" : "proposal_reused";
  await auditWake(admin, organization.id, {
    origin: input.origin, outcome, deterministicFingerprint: wake.fingerprint,
    action: decision.proposal.action, confidence: decision.proposal.confidence,
    lowConfidence: decision.proposal.lowConfidence, proposalId: proposalRecord.id,
    consultedIntelligences: true, executes: false
  });
  return {
    ok: true, origin: input.origin, outcome, proposal: decision.proposal,
    proposalRecord, reason: null, deterministic, consultedIntelligences: true
  };
}

export async function loadGovernanceSummary(
  admin: ReturnType<typeof createAdminClient>,
  now: Date
): Promise<DeterministicGovernanceSummary | null> {
  const nowIso = now.toISOString();
  const in30Days = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const count = (table: string) => admin.from(table).select("id", { count: "exact", head: true });

  const [
    organizationsTotal,
    organizationsProduction,
    organizationsQa,
    organizationsSandbox,
    assignmentsActive,
    assignmentsExpired,
    assignmentsExpiring,
    grantsActive,
    grantsExpired,
    grantsExpiring,
    grantsWithoutExpiry,
    proposalsPending,
    proposalsPendingOld,
    recentAuditEvents,
    assignmentRowsResult,
    credentialRowsResult
  ] = await Promise.all([
    count("organizations"),
    count("organizations").eq("execution_environment", "production"),
    count("organizations").eq("execution_environment", "qa"),
    count("organizations").eq("execution_environment", "sandbox"),
    count("intelligence_assignments").eq("status", "active"),
    count("intelligence_assignments").eq("status", "active").lte("expires_at", nowIso),
    count("intelligence_assignments")
      .eq("status", "active")
      .gt("expires_at", nowIso)
      .lte("expires_at", in30Days),
    count("agent_organization_grants").eq("status", "active"),
    count("agent_organization_grants").eq("status", "active").lte("expires_at", nowIso),
    count("agent_organization_grants")
      .eq("status", "active")
      .gt("expires_at", nowIso)
      .lte("expires_at", in30Days),
    count("agent_organization_grants").eq("status", "active").is("expires_at", null),
    count("agent_action_proposals").eq("status", "pending"),
    count("agent_action_proposals").eq("status", "pending").lt("requested_at", sevenDaysAgo),
    admin
      .from("audit_events")
      .select("id", { count: "exact", head: true })
      .gte("occurred_at", sevenDaysAgo)
      .or("event_type.like.rubi.%,event_type.like.intelligence.%,actor_kind.eq.agent"),
    admin
      .from("intelligence_assignments")
      .select(
        "organization_id, status, expires_at, intelligence_registry!inner(intelligence_type, provider, status)"
      )
      .eq("status", "active")
      .limit(MAX_GOVERNANCE_ROWS),
    admin
      .from("organization_agent_api_credentials")
      .select("organization_id, agent_slug, provider, status")
      .limit(MAX_GOVERNANCE_ROWS)
  ]);

  const counts = [
    organizationsTotal,
    organizationsProduction,
    organizationsQa,
    organizationsSandbox,
    assignmentsActive,
    assignmentsExpired,
    assignmentsExpiring,
    grantsActive,
    grantsExpired,
    grantsExpiring,
    grantsWithoutExpiry,
    proposalsPending,
    proposalsPendingOld,
    recentAuditEvents
  ].map((result) => countValue(result as CountResult));

  if (
    counts.some((value) => value === null) ||
    assignmentRowsResult.error ||
    credentialRowsResult.error ||
    (assignmentRowsResult.data?.length ?? 0) >= MAX_GOVERNANCE_ROWS ||
    (credentialRowsResult.data?.length ?? 0) >= MAX_GOVERNANCE_ROWS
  ) {
    return null;
  }

  const [
    orgTotal,
    orgProduction,
    orgQa,
    orgSandbox,
    assignmentActiveTotal,
    assignmentExpired,
    assignmentExpiring,
    grantActiveTotal,
    grantExpired,
    grantExpiring,
    grantWithoutExpiry,
    pending,
    pendingOld,
    auditEvents
  ] = counts as number[];

  // Credencial esperada por atribuição ativa válida de LLM/decisor. IDs são
  // usados só nesta junção no servidor; para o JEV e para a tela saem counts.
  const verifiedCredentialKeys = new Set(
    ((credentialRowsResult.data ?? []) as Array<Record<string, unknown>>)
      .filter((row) => row.status === "verified")
      .map((row) => `${String(row.organization_id)}:${String(row.agent_slug)}:${String(row.provider)}`)
  );

  let expectedCredentials = 0;
  let verifiedCredentials = 0;
  for (const row of (assignmentRowsResult.data ?? []) as Array<Record<string, unknown>>) {
    const expiresAt = typeof row.expires_at === "string" ? Date.parse(row.expires_at) : null;
    if (expiresAt !== null && (!Number.isFinite(expiresAt) || expiresAt <= now.getTime())) continue;

    const registry = relationRecord(row.intelligence_registry);
    if (!registry || registry.status !== "registered") continue;

    const type = registry.intelligence_type;
    const provider = registry.provider;
    if (type !== "llm" && type !== "decision_engine") continue;
    if (typeof provider !== "string" || !provider) continue;

    const agentSlug = type === "decision_engine" ? JEV_AGENT_SLUG : "rubi";
    const expectedProvider = type === "decision_engine" ? "jev" : provider;
    expectedCredentials += 1;
    if (verifiedCredentialKeys.has(`${String(row.organization_id)}:${agentSlug}:${expectedProvider}`)) {
      verifiedCredentials += 1;
    }
  }

  return {
    organizations: {
      total: orgTotal,
      production: orgProduction,
      qa: orgQa,
      sandbox: orgSandbox
    },
    intelligenceAssignments: {
      active: Math.max(0, assignmentActiveTotal - assignmentExpired),
      expiringWithin30Days: assignmentExpiring,
      expiredButActive: assignmentExpired
    },
    credentials: {
      expected: expectedCredentials,
      verified: verifiedCredentials,
      missingOrUnverified: Math.max(0, expectedCredentials - verifiedCredentials)
    },
    agentGrants: {
      active: Math.max(0, grantActiveTotal - grantExpired),
      expiringWithin30Days: grantExpiring,
      expiredButActive: grantExpired,
      withoutExpiry: grantWithoutExpiry
    },
    proposals: {
      pending,
      pendingOlderThan7Days: pendingOld
    },
    recentGovernanceAuditEvents7Days: auditEvents
  };
}
