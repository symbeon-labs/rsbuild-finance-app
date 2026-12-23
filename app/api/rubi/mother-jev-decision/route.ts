import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { consumeRateLimit } from "@/lib/api/rate-limit";
import { resolveOrgJevCredential } from "@/lib/agent-api-credentials-store";
import { JEV_AGENT_SLUG, JEV_MODEL } from "@/lib/rubi-execution/jev-decisor";
import {
  consultJevGovernance,
  evaluateJevGovernanceGate,
  type DeterministicGovernanceSummary,
  type JevGovernanceGate
} from "@/lib/rubi-execution/jev-governance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { headers: { "Cache-Control": "private, no-store" } };
const MAX_GOVERNANCE_ROWS = 1000;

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
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

/**
 * Primeira decisão JEV da Rubi mãe.
 *
 * Separada da rota de conciliação QA: só a organização RSBUILD/production,
 * só administrador de plataforma com membership owner/admin na mãe, só com
 * grant Rubi contratual de governança, atribuição JEV ativa/contratual e
 * credencial Jev verificada no cofre. O resumo determinístico é calculado no
 * servidor e contém somente contagens; a resposta é proposta, nunca execução.
 */
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "origin_forbidden" }, { status: 403, ...NO_STORE });
  }

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401, ...NO_STORE });
  }
  if (!consumeRateLimit(`${user.id}:/api/rubi/mother-jev-decision`, 10)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429, ...NO_STORE });
  }

  const { data: isPlatformAdministrator, error: platformAdminError } =
    await supabase.rpc("is_platform_administrator");
  if (platformAdminError || isPlatformAdministrator !== true) {
    return NextResponse.json({ error: "mother_governance_forbidden" }, { status: 403, ...NO_STORE });
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: "governance_unavailable" }, { status: 502, ...NO_STORE });
  }

  const { data: organization, error: organizationError } = await admin
    .from("organizations")
    .select("id, slug, execution_environment")
    .eq("slug", "rsbuild")
    .maybeSingle();
  if (organizationError || !organization) {
    return NextResponse.json({ error: "mother_organization_unavailable" }, { status: 502, ...NO_STORE });
  }

  const { data: membership, error: membershipError } = await supabase
    .from("organization_memberships")
    .select("role")
    .eq("organization_id", organization.id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (membershipError || !membership || !["owner", "admin"].includes(String(membership.role))) {
    return NextResponse.json({ error: "mother_governance_forbidden" }, { status: 403, ...NO_STORE });
  }

  const now = new Date();
  const [grantResult, assignmentResult, credentialResult] = await Promise.all([
    admin
      .from("agent_organization_grants")
      .select("status, access_mode, entitled_environments, capabilities, expires_at, agents!inner(slug, status)")
      .eq("organization_id", organization.id)
      .eq("agents.slug", "rubi")
      .maybeSingle(),
    admin
      .from("intelligence_assignments")
      .select(
        "status, access_mode, environments, expires_at, intelligence_registry!inner(intelligence_type, provider, model, status)"
      )
      .eq("organization_id", organization.id)
      .eq("status", "active")
      .eq("access_mode", "contractual")
      .contains("environments", ["production"])
      .eq("intelligence_registry.intelligence_type", "decision_engine")
      .eq("intelligence_registry.model", JEV_MODEL)
      .eq("intelligence_registry.status", "registered")
      .in("intelligence_registry.provider", ["jev", "custom"])
      .limit(5),
    admin
      .from("organization_agent_api_credentials")
      .select("provider, model, status")
      .eq("organization_id", organization.id)
      .eq("agent_slug", JEV_AGENT_SLUG)
      .maybeSingle()
  ]);

  if (grantResult.error || assignmentResult.error || credentialResult.error) {
    return NextResponse.json({ error: "governance_unavailable" }, { status: 502, ...NO_STORE });
  }

  const grantRow = grantResult.data as Record<string, unknown> | null;
  const agentRelation = relationRecord(grantRow?.agents);
  const assignmentRows = (assignmentResult.data ?? []) as Array<Record<string, unknown>>;
  const assignmentRow = assignmentRows.find((row) => {
    const expiresAt = typeof row.expires_at === "string" ? Date.parse(row.expires_at) : null;
    return expiresAt === null || (Number.isFinite(expiresAt) && expiresAt > now.getTime());
  }) ?? assignmentRows[0] ?? null;
  const credentialRow = credentialResult.data as Record<string, unknown> | null;
  const credentialVerified = Boolean(
    credentialRow &&
      credentialRow.provider === "jev" &&
      credentialRow.model === JEV_MODEL &&
      credentialRow.status === "verified"
  );

  const gate: JevGovernanceGate = {
    organizationSlug: organization.slug,
    environment: organization.execution_environment,
    grant: grantRow && agentRelation?.status === "active"
      ? {
          status: typeof grantRow.status === "string" ? grantRow.status : null,
          accessMode: typeof grantRow.access_mode === "string" ? grantRow.access_mode : null,
          entitledEnvironments: stringArray(grantRow.entitled_environments),
          capabilities: stringArray(grantRow.capabilities),
          expiresAt: typeof grantRow.expires_at === "string" ? grantRow.expires_at : null
        }
      : null,
    assignment: assignmentRow
      ? {
          status: typeof assignmentRow.status === "string" ? assignmentRow.status : null,
          accessMode: typeof assignmentRow.access_mode === "string" ? assignmentRow.access_mode : null,
          environments: stringArray(assignmentRow.environments),
          expiresAt: typeof assignmentRow.expires_at === "string" ? assignmentRow.expires_at : null
        }
      : null,
    credentialVerified,
    now
  };

  const gateReason = evaluateJevGovernanceGate(gate);
  if (gateReason) {
    return NextResponse.json(
      { ok: false, model: JEV_MODEL, proposal: null, reason: gateReason, deterministic: null },
      NO_STORE
    );
  }

  const deterministic = await loadGovernanceSummary(admin, now).catch(() => null);
  if (!deterministic) {
    return NextResponse.json(
      { ok: false, model: JEV_MODEL, proposal: null, reason: "diagnostico_indisponivel", deterministic: null },
      NO_STORE
    );
  }

  // Auditoria antes da rede: se não dá para registrar a consulta, o JEV não
  // é chamado. Metadata só com contagens e desfecho, sem nomes/IDs/valores.
  const requestedAudit = await supabase.rpc("record_rubi_tool_audit", {
    p_organization_id: organization.id,
    p_event_type: "rubi.tool.requested",
    p_tool_name: "jev_governanca_mae",
    p_metadata: { deterministic, executes: false }
  });
  if (requestedAudit.error) {
    return NextResponse.json(
      { ok: false, model: JEV_MODEL, proposal: null, reason: "auditoria_indisponivel", deterministic },
      NO_STORE
    );
  }

  const credential = await resolveOrgJevCredential(organization.id);
  const decision = await consultJevGovernance({
    apiKey: credential && credential.model === JEV_MODEL ? credential.apiKey : null,
    model: credential?.model,
    gate,
    summary: deterministic,
    signal: AbortSignal.timeout(15_000)
  });

  try {
    await supabase.rpc("record_rubi_tool_audit", {
      p_organization_id: organization.id,
      p_event_type: decision.ok ? "rubi.tool.read" : "rubi.tool.rejected",
      p_tool_name: "jev_governanca_mae",
      p_metadata: {
        deterministic,
        result: decision.ok
          ? {
              action: decision.proposal.action,
              confidence: decision.proposal.confidence,
              priority: decision.proposal.priority,
              governanceRisk: decision.proposal.governanceRisk,
              executes: false
            }
          : { reason: decision.reason, executes: false }
      }
    });
  } catch {
    // A consulta já foi auditada antes da rede; a proposta continua só proposta.
  }

  return NextResponse.json(
    {
      ok: decision.ok,
      model: decision.model,
      proposal: decision.ok ? decision.proposal : null,
      reason: decision.ok ? null : decision.reason,
      deterministic
    },
    NO_STORE
  );
}

async function loadGovernanceSummary(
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
