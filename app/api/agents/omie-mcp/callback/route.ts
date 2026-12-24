import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAuditEvent } from "@/lib/api/audit";
import { decryptOrganizationSecret, encryptOrganizationSecret } from "@/lib/erp-tenant-keyring";
import { resolveOmieMcpConfig } from "@/lib/omie-mcp";

export const dynamic = "force-dynamic";

/**
 * Callback OAuth do MCP oficial da Omie. Só admin de plataforma, state
 * selado no cofre da organização (PKCE verifier nunca sai do servidor),
 * token cifrado por organização. Qualquer falha: fail-closed, sem token.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const fail = () => NextResponse.redirect(new URL("/?tab=agentes&omieMcp=erro", url.origin));
  const config = resolveOmieMcpConfig();
  const code = url.searchParams.get("code") ?? "";
  const state = url.searchParams.get("state") ?? "";
  const [organizationId, sealed] = [state.slice(0, 36), state.slice(37)];
  if (!config || !code || !sealed) return fail();

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return fail();
  const { data: isAdmin } = await supabase.rpc("is_platform_administrator");
  if (isAdmin !== true) return fail();

  let verifier = "";
  try {
    const payload = JSON.parse(await decryptOrganizationSecret(sealed, organizationId)) as {
      organizationId?: string; verifier?: string; userId?: string; issuedAt?: number;
    };
    if (payload.organizationId !== organizationId || payload.userId !== user.id) return fail();
    if (!payload.issuedAt || Date.now() - payload.issuedAt > 10 * 60 * 1000) return fail();
    verifier = payload.verifier ?? "";
  } catch {
    return fail();
  }
  if (!verifier) return fail();

  const tokenResponse = await fetch(config.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: config.clientId,
      redirect_uri: `${url.origin}/api/agents/omie-mcp/callback`,
      code_verifier: verifier
    })
  }).catch(() => null);
  if (!tokenResponse?.ok) return fail();
  const tokens = await tokenResponse.json().catch(() => null) as {
    access_token?: string; refresh_token?: string; expires_in?: number;
  } | null;
  if (!tokens?.access_token) return fail();

  const admin = createAdminClient();
  const { error } = await admin.from("omie_mcp_connections").upsert({
    organization_id: organizationId,
    status: "connected",
    scope: "read_only",
    access_token_encrypted: await encryptOrganizationSecret(tokens.access_token, organizationId),
    refresh_token_encrypted: tokens.refresh_token
      ? await encryptOrganizationSecret(tokens.refresh_token, organizationId)
      : null,
    token_expires_at: tokens.expires_in
      ? new Date(Date.now() + tokens.expires_in * 1000).toISOString()
      : null,
    connected_by: user.id,
    connected_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
  if (error) return fail();
  await recordAuditEvent({
    organizationId, actorId: user.id,
    eventType: "omie_mcp.connected", entityType: "omie_mcp",
    metadata: { scope: "read_only" }
  });
  return NextResponse.redirect(new URL("/?tab=agentes&omieMcp=conectado", url.origin));
}
