import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { consumeRateLimit } from "@/lib/api/rate-limit";
import {
  buildLocalRubiAssistReply,
  formatEnabledModulesList,
  getRubiSectionMeta,
  isHoldingWorkspace,
  resolveContextualSkills,
  resolveEnabledModules,
  type RubiSkill,
  type RubiWorkspaceContext
} from "@/lib/rubi-context";
import { modulesFromLicenses, toolsVisibleForContext, workspaceForTools, type LicenseRow } from "@/lib/rubi-execution/access";
import { runRubiTurn, type RubiAuditRecord } from "@/lib/rubi-execution/engine";
import { evaluateOrgExecution, parseExecutionEnvironment, resolveExecutionEnv, RUBI_CLIENT_AUDIT_EVENTS } from "@/lib/rubi-execution/policy";
import { createRubiPort, readRubiGrant, type RubiUserDb } from "@/lib/rubi-execution/supabase-port";
import { resolveOrgAgentProvider, resolveOrgJevCredential } from "@/lib/agent-api-credentials-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Cliente recebe função e estado, nunca fornecedor/modelo/motor interno. */
function publicSkills(skills: RubiSkill[]) {
  return skills.slice(0, 6).map((skill) => ({
    title: skill.title,
    subtitle: skill.subtitle,
    statusLabel: skill.statusLabel,
    targetSection: skill.targetSection ?? null
  }));
}

function buildSystemInstruction(context: RubiWorkspaceContext, skills: RubiSkill[], toolNames: string[]): string {
  const meta = getRubiSectionMeta(context.currentSection, context.userEmail);
  const company = context.companyName?.trim() || (isHoldingWorkspace(context) ? "RSBUILD Holding" : "Workspace Operacional");
  const modulesSummary = isHoldingWorkspace(context)
    ? "Holding · Projetos, Governança de Inteligências, Identidades, Auditoria, Sandbox"
    : formatEnabledModulesList(resolveEnabledModules(context));
  const skillList = skills.slice(0, 6).map((skill) => `- ${skill.title} (${skill.statusLabel}): ${skill.subtitle}`).join("\n");
  const toolList = toolNames.length
    ? toolNames.map((name) => `- ${name}`).join("\n")
    : "Nenhuma ferramenta executável neste contexto.";
  return [
    "Você é a Rubi, assistente contextual operacional da plataforma RSBUILD OS.",
    `Organização ativa: ${company} (slug: ${context.organizationSlug || "indefinido"}).`,
    `Tela atual: ${meta.title} (${meta.domain}) — ${meta.brief}`,
    `Módulos habilitados: ${modulesSummary}.`,
    context.userRole ? `Papel do usuário: ${context.userRole}.` : "",
    "Regras estritas:",
    "1. Responda em português do Brasil de forma objetiva.",
    "2. Nunca invente valores financeiros, saldos, extratos ou registros.",
    "3. Só peça ferramentas desta lista. Qualquer outro nome será recusado.",
    "4. Ferramentas de escrita apenas propõem. Não diga que algo foi gravado ou enviado ao ERP.",
    "5. Não repita descrições bancárias, documentos, chaves ou nomes de contraparte.",
    "Skills disponíveis neste contexto:",
    skillList,
    "Ferramentas disponíveis:",
    toolList
  ].filter(Boolean).join("\n");
}

async function authorizeRequest(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return { user: null, supabase: null, error: "origin_forbidden" as const };
  }
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { user: null, supabase: null, error: "unauthenticated" as const };
  if (!consumeRateLimit(`${user.id}:/api/rubi/assist`, 30)) {
    return { user: null, supabase: null, error: "rate_limited" as const };
  }
  return { user, supabase, error: null };
}

async function loadVerifiedContext(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  userEmail: string | null | undefined,
  requested: RubiWorkspaceContext
) {
  const organizationId = requested.organizationId ?? "";
  if (!UUID.test(organizationId)) return null;
  const membership = await supabase
    .from("organization_memberships")
    .select("role, organizations!inner(slug, display_name, execution_environment)")
    .eq("organization_id", organizationId)
    .eq("user_id", userId)
    .maybeSingle();
  if (membership.error || !membership.data) return null;
  const relation = membership.data.organizations as unknown as { slug?: string; display_name?: string; execution_environment?: string } | Array<{ slug?: string; display_name?: string; execution_environment?: string }>;
  const organization = Array.isArray(relation) ? relation[0] : relation;
  const licenses = await supabase
    .from("organization_capability_licenses")
    .select("capability_key, license_status, operational_status, entitled_environments, expires_at")
    .eq("organization_id", organizationId);
  const rows = licenses.error ? [] : (licenses.data ?? []) as LicenseRow[];
  const slug = organization?.slug ?? "";
  const environment = parseExecutionEnvironment(organization?.execution_environment);
  return workspaceForTools({
    organizationId,
    organizationSlug: slug,
    environment,
    userRole: String(membership.data.role),
    userEmail,
    enabledModules: isHoldingWorkspace({ organizationSlug: slug })
      ? { finance: true, reconciliation: true, logistics: true, audit: true }
      : modulesFromLicenses(environment, rows),
    companyName: organization?.display_name ?? undefined,
    currentSection: requested.currentSection
  });
}

function executionStatus(
  grant: Awaited<ReturnType<typeof readRubiGrant>>,
  provider: { supportsTools: boolean } | null,
  environment?: "production" | "qa" | "sandbox" | null
) {
  const env = resolveExecutionEnv(process.env);
  const gate = evaluateOrgExecution({ env, grant, environment });
  if (!provider) return { executionEnabled: false, executionReason: "ia_nao_configurada" };
  if (!provider.supportsTools) return { executionEnabled: false, executionReason: "provedor_somente_texto" };
  return { executionEnabled: gate.enabled, executionReason: gate.reason };
}

async function auditWithSession(supabase: RubiUserDb, event: RubiAuditRecord) {
  if (!RUBI_CLIENT_AUDIT_EVENTS.includes(event.eventType as typeof RUBI_CLIENT_AUDIT_EVENTS[number])) return;
  try {
    const result = await supabase.rpc("record_rubi_tool_audit", {
      p_organization_id: event.organizationId,
      p_event_type: event.eventType,
      p_tool_name: event.tool,
      p_metadata: { params: event.params, result: event.result }
    });
    if (result.error) throw new Error(result.error.message);
  } catch (error) {
    console.error(JSON.stringify({ event: "rubi_audit_failed", tool: event.tool }));
    throw error;
  }
}

export async function GET(request: Request) {
  const access = await authorizeRequest(request);
  if (access.error || !access.user || !access.supabase) {
    const status = access.error === "unauthenticated" ? 401 : access.error === "rate_limited" ? 429 : 403;
    return NextResponse.json({ error: access.error }, { status });
  }
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const verified = UUID.test(organizationId)
    ? await loadVerifiedContext(access.supabase, access.user.id, access.user.email, { organizationId })
    : null;
  const provider = await resolveOrgAgentProvider(verified?.organizationId ?? "");
  const db = access.supabase as unknown as RubiUserDb;
  const grant = verified?.organizationId ? await readRubiGrant(db, verified.organizationId).catch(() => null) : null;
  const execution = executionStatus(grant, provider, verified?.environment);
  return NextResponse.json({
    ok: true,
    intelligenceConnected: provider !== null,
    conversationConnected: provider !== null,
    decisionConfigured: verified?.organizationId ? (await resolveOrgJevCredential(verified.organizationId)) !== null : false,
    executionEnabled: execution.executionEnabled,
    executionReason: verified ? execution.executionReason : "org_desligada"
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const access = await authorizeRequest(request);
  if (access.error || !access.user || !access.supabase) {
    const status = access.error === "unauthenticated" ? 401 : access.error === "rate_limited" ? 429 : 403;
    return NextResponse.json({ error: access.error }, { status });
  }

  const body = await request.json().catch(() => null) as { prompt?: unknown; context?: RubiWorkspaceContext } | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  const prompt = String(body.prompt ?? "").trim();
  if (!prompt || prompt.length > 1200) return NextResponse.json({ error: "invalid_prompt" }, { status: 400 });

  const requested = body.context && typeof body.context === "object" ? body.context : {};
  const verified = await loadVerifiedContext(access.supabase, access.user.id, access.user.email, requested);
  const context = verified ?? {};
  const skills = resolveContextualSkills(verified ?? undefined);
  const localFallback = buildLocalRubiAssistReply(prompt, verified ?? undefined);

  // Selected reconciliation data is client-provided context. Keep it in the
  // deterministic local explanation path only; never pass it to the LLM/tool loop.
  if (requested.selectedReconciliation) {
    const selectedContext = {
      ...(verified ?? {}),
      selectedReconciliation: requested.selectedReconciliation
    };
    const selectedFallback = buildLocalRubiAssistReply(prompt, selectedContext);
    return NextResponse.json({
      ok: true,
      mode: "local_context",
      reply: selectedFallback.reply,
      suggestedSection: selectedFallback.suggestedSection,
      activeSkills: publicSkills(skills),
      // Sem fallback de chave global: configurada é a credencial do tenant.
      aiConfigured: verified?.organizationId
        ? (await resolveOrgAgentProvider(verified.organizationId)) !== null
        : false,
      executionEnabled: false,
      executionReason: "dados_financeiros_locais",
      toolTrace: [],
      proposals: []
    }, { headers: { "Cache-Control": "private, no-store" } });
  }
  const provider = await resolveOrgAgentProvider(verified?.organizationId ?? "");

  const db = access.supabase as unknown as RubiUserDb;
  const grant = verified?.organizationId ? await readRubiGrant(db, verified.organizationId).catch(() => null) : null;
  const env = resolveExecutionEnv(process.env);
  const port = createRubiPort(db, verified?.organizationId ?? "00000000-0000-4000-8000-000000000000");
  const visible = verified ? toolsVisibleForContext(verified, grant?.capabilities ?? []) : [];
  const turn = await runRubiTurn({
    prompt,
    context: verified ?? context,
    session: {
      organizationId: verified?.organizationId ?? "",
      userId: access.user.id,
      role: verified?.userRole ?? "viewer"
    },
    grant,
    env,
    provider,
    port,
    audit: (event) => auditWithSession(db, event),
    system: buildSystemInstruction(verified ?? context, skills, visible.map((tool) => tool.name))
  });

  return NextResponse.json({
    ok: true,
    mode: turn.mode === "llm" ? "conversation" : turn.mode,
    reply: turn.reply,
    suggestedSection: localFallback.suggestedSection,
    activeSkills: publicSkills(skills),
    aiConfigured: turn.aiConfigured,
    executionEnabled: turn.executionEnabled,
    executionReason: turn.executionReason,
    toolTrace: turn.toolTrace,
    proposals: turn.proposals
  }, { headers: { "Cache-Control": "private, no-store" } });
}
