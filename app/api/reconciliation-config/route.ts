import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { recordAuditEvent } from "@/lib/api/audit";
import {
  parseReconciliationConfigUpdate,
  resolveServerReconciliationConfig
} from "@/lib/reconciliation-config-server";

export const dynamic = "force-dynamic";

/**
 * Config da régua por organização, no servidor (lote 5). GET devolve a
 * config resolvida (fachada congelada + recorte salvo); PUT (owner/admin)
 * salva só includeSettledTitles — campo congelado é recusado nomeado.
 */
export async function GET(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin", "operator", "viewer"], "reconciliation");
  if (!guard.ok) return guard.response;
  const { data, error } = await guard.ctx.supabase
    .from("organization_reconciliation_config")
    .select("organization_id, include_settled_titles, updated_by, updated_at")
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (error) return NextResponse.json({ error: "reconciliation_config_unavailable" }, { status: 502 });
  return NextResponse.json(
    { config: resolveServerReconciliationConfig(data), source: data ? "server" : "default" },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}

export async function PUT(request: Request) {
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const organizationId = String(body?.organizationId ?? "");
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin"], "reconciliation");
  if (!guard.ok) return guard.response;
  const parsed = parseReconciliationConfigUpdate(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { data, error } = await guard.ctx.supabase
    .from("organization_reconciliation_config")
    .upsert({
      organization_id: organizationId,
      include_settled_titles: parsed.includeSettledTitles,
      updated_by: guard.ctx.userId,
      updated_at: new Date().toISOString()
    }, { onConflict: "organization_id" })
    .select("organization_id, include_settled_titles, updated_by, updated_at")
    .single();
  if (error || !data) return NextResponse.json({ error: "reconciliation_config_save_failed" }, { status: 502 });
  await recordAuditEvent({
    organizationId,
    actorId: guard.ctx.userId,
    actorEmail: guard.ctx.userEmail,
    eventType: "reconciliation_config.updated",
    entityType: "organization_reconciliation_config",
    entityId: organizationId,
    metadata: { includeSettledTitles: parsed.includeSettledTitles }
  });
  return NextResponse.json(
    { config: resolveServerReconciliationConfig(data), source: "server" },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
