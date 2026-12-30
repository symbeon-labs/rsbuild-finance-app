import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { consumeRateLimit } from "@/lib/api/rate-limit";
import { recordAuditEvent } from "@/lib/api/audit";
import { decryptOrganizationSecret, encryptOrganizationSecret } from "@/lib/erp-tenant-keyring";
import { claimOmieSyncLock, finishOmieSyncLock } from "@/lib/api/omie-sync-lock";
import { OMIE_PROVENANCE_ADAPTER_VERSION } from "@/lib/omie/extraction-provenance";
import {
  bindOmieMcpExecution,
  buildAuthorizeUrl,
  callOmieMcpTool,
  createPkcePair,
  decideOmieMcpCall,
  OMIE_MCP_CAPABILITY,
  resolveOmieMcpConfig
} from "@/lib/omie-mcp";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const NO_STORE = { "Cache-Control": "private, no-store" };

/** Governança RSBUILD: só admin de plataforma conecta/consulta o MCP Omie. */
async function authorize(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return { user: null, error: "origin_forbidden", status: 403 };
  }
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { user: null, error: "unauthenticated", status: 401 };
  if (!consumeRateLimit(`${user.id}:/api/agents/omie-mcp`, 30)) {
    return { user: null, error: "rate_limited", status: 429 };
  }
  const { data: isAdmin, error: adminError } = await supabase.rpc("is_platform_administrator");
  if (adminError || isAdmin !== true) return { user: null, error: "agents_forbidden", status: 403 };
  return { user, error: null, status: 200 };
}

async function organizationEnvironment(organizationId: string): Promise<string | null> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("organizations")
    .select("execution_environment")
    .eq("id", organizationId)
    .maybeSingle();
  return (data?.execution_environment as string | undefined) ?? null;
}

export async function GET(request: Request) {
  const access = await authorize(request);
  if (!access.user) return NextResponse.json({ error: access.error }, { status: access.status, headers: NO_STORE });
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  if (!UUID.test(organizationId)) {
    return NextResponse.json({ error: "invalid_organization" }, { status: 400, headers: NO_STORE });
  }
  const config = resolveOmieMcpConfig();
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("omie_mcp_connections")
      .select("status, scope, token_expires_at, connected_at")
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (error) throw new Error(error.code);
    const expired = data?.token_expires_at && Date.parse(data.token_expires_at) < Date.now();
    return NextResponse.json({
      configured: Boolean(config),
      status: !data ? "disconnected" : expired && data.status === "connected" ? "expired" : data.status,
      scope: "read_only",
      connectedAt: data?.connected_at ?? null
    }, { headers: NO_STORE });
  } catch {
    // Migration ainda não aplicada: estado honesto, fail-closed.
    return NextResponse.json(
      { configured: Boolean(config), status: "unavailable", scope: "read_only", connectedAt: null },
      { headers: NO_STORE }
    );
  }
}

export async function POST(request: Request) {
  const access = await authorize(request);
  if (!access.user) return NextResponse.json({ error: access.error }, { status: access.status, headers: NO_STORE });
  const body = await request.json().catch(() => null) as {
    action?: unknown; organizationId?: unknown; operation?: unknown;
    toolName?: unknown; arguments?: unknown;
  } | null;
  const organizationId = String(body?.organizationId ?? "");
  if (!UUID.test(organizationId)) {
    return NextResponse.json({ error: "invalid_organization" }, { status: 400, headers: NO_STORE });
  }
  const config = resolveOmieMcpConfig();
  const environment = await organizationEnvironment(organizationId);

  if (body?.action === "connect") {
    if (!config) return NextResponse.json({ error: "omie_mcp_not_configured" }, { status: 503, headers: NO_STORE });
    if (environment !== "qa") {
      return NextResponse.json({ error: "omie_mcp_qa_only" }, { status: 403, headers: NO_STORE });
    }
    const { verifier, challenge } = createPkcePair();
    const sealed = await encryptOrganizationSecret(
      JSON.stringify({ organizationId, verifier, userId: access.user.id, issuedAt: Date.now() }),
      organizationId
    );
    const state = `${organizationId}.${sealed}`;
    const redirectUri = `${new URL(request.url).origin}/api/agents/omie-mcp/callback`;
    return NextResponse.json(
      { authorizeUrl: buildAuthorizeUrl({ config, redirectUri, state, codeChallenge: challenge }) },
      { headers: NO_STORE }
    );
  }

  if (body?.action === "query") {
    const operation = String(body?.operation ?? "");
    const admin = createAdminClient();
    const [{ data: connection }, { data: license }, { count }] = await Promise.all([
      admin.from("omie_mcp_connections")
        .select("status, access_token_encrypted, token_expires_at")
        .eq("organization_id", organizationId).maybeSingle(),
      admin.from("organization_capability_licenses")
        .select("license_status, operational_status, entitled_environments, expires_at")
        .eq("organization_id", organizationId)
        .eq("capability_key", OMIE_MCP_CAPABILITY).maybeSingle(),
      admin.from("omie_mcp_calls")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", organizationId)
        .eq("outcome", "allowed")
        .gte("created_at", new Date(new Date().setHours(0, 0, 0, 0)).toISOString())
    ]);
    const hasCapability = Boolean(
      license && license.license_status === "granted" && license.operational_status === "active"
      && (license.entitled_environments ?? []).includes("qa")
      && (!license.expires_at || Date.parse(license.expires_at) > Date.now())
    );
    const connected = Boolean(
      connection?.status === "connected" && connection.access_token_encrypted
      && (!connection.token_expires_at || Date.parse(connection.token_expires_at) > Date.now())
    );
    const decision = decideOmieMcpCall({
      config, connected, operation,
      toolName: body?.toolName, arguments: body?.arguments,
      callsToday: count ?? 0, hasCapability, environment
    });
    await admin.from("omie_mcp_calls").insert({
      organization_id: organizationId,
      operation: operation.slice(0, 120),
      outcome: decision.allowed ? "allowed" : "refused",
      refusal: decision.refusal ?? null
    }).then(() => undefined, () => undefined);
    await recordAuditEvent({
      organizationId,
      actorId: access.user.id,
      eventType: decision.allowed ? "omie_mcp.query" : "omie_mcp.refused",
      entityType: "omie_mcp",
      metadata: { operation: operation.slice(0, 120), refusal: decision.refusal ?? null }
    });
    if (!decision.allowed) {
      return NextResponse.json({ error: "omie_mcp_refused", refusal: decision.refusal }, { status: 403, headers: NO_STORE });
    }
    try {
      const accessToken = await decryptOrganizationSecret(
        connection!.access_token_encrypted as string, organizationId
      );
      // Executa exatamente o que foi validado: tool fixa do servidor e
      // argumentos amarrados à operação (cliente não troca a execução).
      const bound = bindOmieMcpExecution({
        operation, toolName: body?.toolName, arguments: body?.arguments
      });
      if (!bound) {
        return NextResponse.json(
          { error: "omie_mcp_refused", refusal: "write_refused" },
          { status: 403, headers: NO_STORE }
        );
      }
      // Fila única Omie no banco também para o MCP: consulta MCP não
      // corre em paralelo com sincronização do mesmo workspace.
      const claim = await claimOmieSyncLock(admin, {
        organizationId,
        mode: "omie_mcp_query",
        actorId: access.user.id,
        adapterVersion: OMIE_PROVENANCE_ADAPTER_VERSION,
        summary: { operation: operation.slice(0, 120) }
      });
      if (!claim.ok) {
        return NextResponse.json({ error: claim.error, detail: claim.detail }, { status: claim.status, headers: NO_STORE });
      }
      try {
        const result = await callOmieMcpTool({
          accessToken,
          toolName: bound.toolName,
          arguments: bound.arguments
        });
        await finishOmieSyncLock(admin, { organizationId, runId: claim.runId, status: "succeeded", summary: { operation: operation.slice(0, 120) } });
        return NextResponse.json({ result }, { headers: NO_STORE });
      } catch (error) {
        await finishOmieSyncLock(admin, { organizationId, runId: claim.runId, status: "failed", summary: { operation: operation.slice(0, 120) } });
        throw error;
      }
    } catch {
      return NextResponse.json({ error: "omie_mcp_query_failed" }, { status: 502, headers: NO_STORE });
    }
  }

  return NextResponse.json({ error: "invalid_action" }, { status: 400, headers: NO_STORE });
}

export async function DELETE(request: Request) {
  const access = await authorize(request);
  if (!access.user) return NextResponse.json({ error: access.error }, { status: access.status, headers: NO_STORE });
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  if (!UUID.test(organizationId)) {
    return NextResponse.json({ error: "invalid_organization" }, { status: 400, headers: NO_STORE });
  }
  const admin = createAdminClient();
  await admin.from("omie_mcp_connections").upsert({
    organization_id: organizationId,
    status: "disconnected",
    access_token_encrypted: null,
    refresh_token_encrypted: null,
    token_expires_at: null,
    updated_at: new Date().toISOString()
  });
  await recordAuditEvent({
    organizationId, actorId: access.user.id,
    eventType: "omie_mcp.disconnected", entityType: "omie_mcp", metadata: {}
  });
  return NextResponse.json({ status: "disconnected" }, { headers: NO_STORE });
}
