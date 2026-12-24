import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { consumeRateLimit } from "@/lib/api/rate-limit";
import { recordAuditEvent } from "@/lib/api/audit";

export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Regularização de concessão: validade futura + teto diário obrigatórios.
 * Só administrador da plataforma; antes/depois auditados no workspace.
 * Não amplia capacidade, ambiente nem modo de acesso.
 */
export async function PATCH(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ error: "origin_forbidden" }, { status: 403 });
  }
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  if (!consumeRateLimit(`${user.id}:/api/agent-grants`)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }
  const { data: isPlatformAdministrator } = await supabase.rpc("is_platform_administrator");
  if (isPlatformAdministrator !== true) {
    return NextResponse.json({ error: "agents_forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const grantId = String(body?.grantId ?? "");
  const expiresAtRaw = String(body?.expiresAt ?? "");
  const dailyTokenBudget = Number(body?.dailyTokenBudget);
  const expiry = Date.parse(expiresAtRaw);
  if (!UUID_PATTERN.test(grantId)) return NextResponse.json({ error: "invalid_grant" }, { status: 400 });
  if (!Number.isFinite(expiry) || expiry <= Date.now()) {
    return NextResponse.json({ error: "invalid_expiry", detail: "Validade precisa ser futura." }, { status: 400 });
  }
  if (!Number.isInteger(dailyTokenBudget) || dailyTokenBudget <= 0 || dailyTokenBudget > 2_000_000) {
    return NextResponse.json({ error: "invalid_daily_budget", detail: "Teto diário precisa ser inteiro positivo." }, { status: 400 });
  }

  const { data: before, error: readError } = await supabase
    .from("agent_organization_grants")
    .select("id, organization_id, agent_id, status, expires_at, daily_token_budget")
    .eq("id", grantId).maybeSingle();
  if (readError || !before) return NextResponse.json({ error: "grant_not_found" }, { status: 404 });

  const expiresAt = new Date(expiry).toISOString();
  const { data: updated, error: updateError } = await supabase
    .from("agent_organization_grants")
    .update({ expires_at: expiresAt, daily_token_budget: dailyTokenBudget })
    .eq("id", grantId)
    .select("id, organization_id, status, expires_at, daily_token_budget")
    .maybeSingle();
  if (updateError || !updated) {
    return NextResponse.json({ error: "grant_update_failed" }, { status: 502 });
  }

  await recordAuditEvent({
    organizationId: before.organization_id,
    actorId: user.id,
    actorEmail: user.email ?? null,
    eventType: "agent.grant.limits_regularized",
    entityType: "agent_organization_grant",
    entityId: grantId,
    metadata: {
      scope: "workspace",
      agentId: before.agent_id,
      before: { expiresAt: before.expires_at, dailyTokenBudget: before.daily_token_budget },
      after: { expiresAt, dailyTokenBudget },
      executes: false,
    },
  });
  return NextResponse.json({ ok: true, grant: updated }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
