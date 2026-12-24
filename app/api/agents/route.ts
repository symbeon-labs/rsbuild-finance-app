import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { consumeRateLimit } from "@/lib/api/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { nextMotherWakeAt } from "@/lib/rubi-execution/mother-wake";
import { buildChildMemory, motherMemoryAggregate } from "@/lib/child-memory";

export const dynamic = "force-dynamic";

/**
 * Agent Governance API — console técnico com registro, escopos e fila HITL.
 * Restrito ao owner institucional RSBUILD. Administradores e operadores
 * recebem apenas a visão institucional sanitizada no frontend.
 */
export async function GET(request: Request) {
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) {
      return NextResponse.json({ error: "origin_forbidden" }, { status: 403 });
    }

    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
    }
    if (!consumeRateLimit(`${user.id}:/api/agents`)) {
      return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    }

    const { data: isPlatformAdministrator, error: platformAdminError } =
      await supabase.rpc("is_platform_administrator");

    if (platformAdminError || isPlatformAdministrator !== true) {
      return NextResponse.json({ error: "agents_forbidden" }, { status: 403 });
    }

    const [agentsRes, grantsRes, proposalsRes, orgsRes] = await Promise.all([
      supabase.from("agents").select("*").order("display_name"),
      supabase.from("agent_organization_grants").select("*").limit(1000),
      supabase.from("agent_action_proposals")
        .select("*")
        .order("requested_at", { ascending: false })
        .limit(200),
      supabase.from("organizations").select("id, slug, display_name, execution_environment").order("display_name").limit(500)
    ]);

    const firstError = [agentsRes, grantsRes, proposalsRes, orgsRes].find((r) => r.error);
    if (firstError?.error) {
      console.error(JSON.stringify({ event: "agents_query_failed", code: firstError.error.code }));
      return NextResponse.json({ error: "agents_unavailable" }, { status: 502 });
    }

    // Cérebro operacional (todos os agentes): consumo, eventos e memória são
    // agregados de contagem lidos no servidor — nenhum conteúdo financeiro,
    // descrição ou contraparte sai daqui. Falha aqui não derruba a governança:
    // a aba mostra "sem leitura" em vez de inventar número.
    const brain = await loadBrainAggregates().catch(() => null);
    const motherWake = await loadMotherWake(orgsRes.data ?? []).catch(() => null);
    const childMemory = await loadChildMemory(
      orgsRes.data ?? [], proposalsRes.data ?? [], grantsRes.data ?? []
    ).catch(() => null);

    const orgName = new Map((orgsRes.data ?? []).map((o: any) => [o.id, o.display_name]));
    const agentName = new Map((agentsRes.data ?? []).map((a: any) => [a.id, a.display_name]));

    return NextResponse.json({
      agents: (agentsRes.data ?? []).map((a: any) => ({
        id: a.id,
        slug: a.slug,
        displayName: a.display_name,
        description: a.description,
        kind: a.kind,
        status: a.status,
        version: a.version,
        capabilities: a.capabilities ?? [],
        protocol: a.protocol,
        createdAt: a.created_at
      })),
      grants: (grantsRes.data ?? []).map((g: any) => ({
        id: g.id,
        agentId: g.agent_id,
        agentName: agentName.get(g.agent_id) ?? null,
        organizationId: g.organization_id,
        organizationName: orgName.get(g.organization_id) ?? null,
        capabilities: g.capabilities ?? [],
        status: g.status,
        dailyTokenBudget: g.daily_token_budget ?? null,
        expiresAt: g.expires_at ?? null,
        accessMode: g.access_mode ?? null,
        entitledEnvironments: g.entitled_environments ?? null,
        createdAt: g.created_at
      })),
      proposals: (proposalsRes.data ?? []).map((p: any) => ({
        id: p.id,
        agentId: p.agent_id,
        agentName: agentName.get(p.agent_id) ?? null,
        organizationId: p.organization_id,
        organizationName: orgName.get(p.organization_id) ?? null,
        actionType: p.action_type,
        title: p.title,
        summary: p.summary,
        payload: p.payload ?? {},
        status: p.status,
        requestedAt: p.requested_at,
        decidedBy: p.decided_by,
        decidedAt: p.decided_at,
        decisionReason: p.decision_reason,
        executedAt: p.executed_at,
        capability: p.capability ?? null,
        inputFingerprint: p.input_fingerprint ?? null,
        payloadHash: p.payload_hash ?? null
      })),
      organizations: (orgsRes.data ?? []).map((o: any) => ({
        id: o.id,
        slug: o.slug,
        displayName: o.display_name,
        environment: o.execution_environment ?? null
      })),
      brain,
      motherWake,
      childMemory,
      role: "platform_admin"
    }, {
      status: 200,
      headers: { "Cache-Control": "private, no-store" }
    });
  } catch (err: any) {
    console.error("Critical error in /api/agents:", err);
    return NextResponse.json({ error: "agents_error" }, { status: 500 });
  }
}

async function loadBrainAggregates() {
  const admin = createAdminClient();
  const since7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const [usageRes, eventsRes, memoryRes] = await Promise.all([
    admin.from("audit_events")
      .select("organization_id, occurred_at, metadata")
      .eq("event_type", "rubi.llm.usage")
      .gte("occurred_at", since7d)
      .limit(5000),
    admin.from("audit_events")
      .select("organization_id, event_type, occurred_at, actor_kind, agent_id")
      .or("event_type.like.rubi.%,actor_kind.eq.agent")
      .order("occurred_at", { ascending: false })
      .limit(50),
    admin.from("reconciliation_decisions")
      .select("organization_id, decision_type, created_at")
      .order("created_at", { ascending: false })
      .limit(5000)
  ]);
  if (usageRes.error || eventsRes.error || memoryRes.error) return null;

  const usageByOrg = new Map<string, { today: number; last7d: number }>();
  for (const row of usageRes.data ?? []) {
    const tokens = Number((row.metadata as { tokens?: unknown } | null)?.tokens);
    if (!Number.isInteger(tokens) || tokens < 1 || tokens > 8192) continue;
    const entry = usageByOrg.get(row.organization_id) ?? { today: 0, last7d: 0 };
    entry.last7d += tokens;
    if (new Date(row.occurred_at).getTime() >= startOfToday.getTime()) entry.today += tokens;
    usageByOrg.set(row.organization_id, entry);
  }

  const memoryByOrg = new Map<string, { total: number; lastAt: string | null }>();
  for (const row of memoryRes.data ?? []) {
    const entry = memoryByOrg.get(row.organization_id) ?? { total: 0, lastAt: null };
    entry.total += 1;
    if (!entry.lastAt) entry.lastAt = row.created_at;
    memoryByOrg.set(row.organization_id, entry);
  }

  return {
    usageByOrganization: Object.fromEntries(usageByOrg),
    memoryByOrganization: Object.fromEntries(memoryByOrg),
    recentEvents: (eventsRes.data ?? []).map((e: any) => ({
      organizationId: e.organization_id,
      eventType: e.event_type,
      occurredAt: e.occurred_at,
      actorKind: e.actor_kind ?? null,
      agentId: e.agent_id ?? null
    }))
  };
}

async function loadMotherWake(orgs: Array<{ id: string; slug: string }>) {
  const mother = orgs.find((o) => o.slug === "rsbuild");
  if (!mother) return null;
  const admin = createAdminClient();
  const [{ data: wake }, { data: proposal }] = await Promise.all([
    admin.from("audit_events")
      .select("occurred_at, metadata")
      .eq("organization_id", mother.id)
      .eq("event_type", "rubi.mother.wake")
      .order("occurred_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin.from("agent_action_proposals")
      .select("id, title, status, requested_at")
      .eq("organization_id", mother.id)
      .eq("tool_name", "decisao_governanca_mae")
      .order("requested_at", { ascending: false })
      .limit(1)
      .maybeSingle()
  ]);
  const meta = (wake?.metadata ?? {}) as Record<string, unknown>;
  return {
    awake: true,
    lastWakeAt: wake?.occurred_at ?? null,
    lastOutcome: typeof meta.outcome === "string" ? meta.outcome : null,
    lastOrigin: typeof meta.origin === "string" ? meta.origin : null,
    // Decisão (função, sem provedor/modelo): ação + confiança registradas.
    decisionAction: typeof meta.action === "string" ? meta.action : null,
    decisionConfidence: typeof meta.confidence === "number" ? meta.confidence : null,
    nextWakeAt: nextMotherWakeAt().toISOString(),
    lastProposal: proposal
      ? { id: proposal.id, title: proposal.title, status: proposal.status, requestedAt: proposal.requested_at }
      : null
  };
}

/**
 * Memória viva do filho: linha do tempo por workspace montada no servidor
 * das fontes append-only existentes (lib/child-memory). Só governança
 * RSBUILD (platform admin, checado acima) recebe; a mãe, no fluxo dela,
 * continua vendo só agregados/escalações — motherAggregate não carrega
 * raciocínio nem fato cru. Sem contraparte, valor ou documento: as colunas
 * financeiras cruas nem são selecionadas. Falha = null ("sem leitura").
 */
async function loadChildMemory(
  orgs: Array<{ id: string; slug: string }>,
  proposals: Array<Record<string, unknown>>,
  grants: Array<Record<string, unknown>>
) {
  const children = orgs.filter((o) => o.slug !== "rsbuild");
  if (children.length === 0) return { byOrganization: {}, motherAggregate: motherMemoryAggregate({}) };
  const admin = createAdminClient();
  const [auditRes, recRes, dreRes, dreEventsRes, settleRes, allocRes] = await Promise.all([
    admin.from("audit_events")
      .select("id, organization_id, event_type, entity_type, entity_id, occurred_at, correlation_id, metadata, actor_kind, agent_id")
      .or("event_type.like.rubi.%,actor_kind.eq.agent")
      .order("occurred_at", { ascending: false })
      .limit(1000),
    admin.from("reconciliation_decisions")
      .select("id, organization_id, financial_record_id, decision_type, justification, created_at")
      .order("created_at", { ascending: false })
      .limit(1000),
    admin.from("dre_classifications")
      .select("id, organization_id, financial_record_id, account_code, treatment, confidence, status, reason, source, rule_version, reviewed_at, created_at, updated_at")
      .order("updated_at", { ascending: false })
      .limit(1000),
    admin.from("dre_classification_events")
      .select("id, organization_id, financial_record_id, event_type, reason, created_at")
      .order("created_at", { ascending: false })
      .limit(1000),
    admin.from("settlements")
      .select("id, organization_id, receivable_title_id, observation, status, created_at")
      .not("observation", "is", null)
      .order("created_at", { ascending: false })
      .limit(500),
    admin.from("payable_payment_allocations")
      .select("id, organization_id, payable_title_id, financial_record_id, observation, status, idempotency_key, created_at")
      .not("observation", "is", null)
      .order("created_at", { ascending: false })
      .limit(500)
  ]);
  if ([auditRes, recRes, dreRes, dreEventsRes, settleRes, allocRes].some((r) => r.error)) return null;

  const sources = {
    auditEvents: (auditRes.data ?? []) as Array<Record<string, unknown>>,
    reconciliationDecisions: (recRes.data ?? []) as Array<Record<string, unknown>>,
    dreClassifications: (dreRes.data ?? []) as Array<Record<string, unknown>>,
    dreEvents: (dreEventsRes.data ?? []) as Array<Record<string, unknown>>,
    settlements: (settleRes.data ?? []) as Array<Record<string, unknown>>,
    allocations: (allocRes.data ?? []) as Array<Record<string, unknown>>,
    proposals,
    grants
  };
  const byOrganization: Record<string, ReturnType<typeof buildChildMemory>> = {};
  for (const child of children) {
    byOrganization[child.id] = buildChildMemory(sources, child.id);
  }
  return {
    byOrganization,
    motherAggregate: motherMemoryAggregate(
      Object.fromEntries(Object.entries(byOrganization).map(([id, v]) => [id, v.items]))
    )
  };
}
