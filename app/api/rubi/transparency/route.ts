import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { getAdminClient } from "@/lib/supabase/admin";
import { isRsbuildOrganizationSlug } from "@/lib/audit-session-scope";
import {
  activeInstanceOrganizationIds,
  mergeTransparencyLines,
  transparencyLineFromAudit,
  transparencyLineFromProposal
} from "@/lib/rubi-transparency";

export const dynamic = "force-dynamic";

/**
 * Transparência da Rubi na Central: registros reais do workspace
 * (auditoria + propostas) e instâncias ativas por concessão.
 * Central RSBUILD vê todas as instâncias; cliente vê só a dele.
 * Nenhum nome de provedor/modelo, nenhuma metadata crua.
 */
export async function GET(request: Request) {
  const organizationId = new URL(request.url).searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(request, organizationId);
  if (!guard.ok) return guard.response;

  const admin = getAdminClient();
  if (!admin) return NextResponse.json({ error: "transparency_unavailable" }, { status: 502 });

  const { data: org } = await admin
    .from("organizations").select("slug, display_name").eq("id", organizationId).maybeSingle();
  const isCentral = isRsbuildOrganizationSlug(org?.slug ?? null);

  const [auditRes, proposalsRes, grantsRes] = await Promise.all([
    admin.from("audit_events")
      .select("id, event_type, occurred_at, metadata")
      .eq("organization_id", organizationId)
      .or("event_type.like.rubi.%,event_type.like.intelligence.%")
      .order("occurred_at", { ascending: false })
      .limit(40),
    admin.from("agent_action_proposals")
      .select("id, status, requested_at, decided_at")
      .eq("organization_id", organizationId)
      .order("requested_at", { ascending: false })
      .limit(15),
    admin.from("agent_organization_grants")
      .select("organization_id, status, expires_at")
      .eq("status", "active")
      .limit(500)
  ]);

  if (auditRes.error || proposalsRes.error || grantsRes.error) {
    return NextResponse.json({ error: "transparency_unavailable" }, { status: 502 });
  }

  const lines = mergeTransparencyLines([
    ...(auditRes.data ?? []).map(transparencyLineFromAudit).filter((l) => l !== null),
    ...(proposalsRes.data ?? []).map(transparencyLineFromProposal)
  ]);

  const activeIds = activeInstanceOrganizationIds(grantsRes.data ?? []);
  let instances: { total: number; workspaces: string[]; scope: "central" | "workspace" };
  if (isCentral) {
    const { data: orgs } = await admin
      .from("organizations").select("id, display_name").in("id", activeIds.length ? activeIds : ["00000000-0000-0000-0000-000000000000"]);
    instances = {
      total: activeIds.length,
      workspaces: (orgs ?? []).map((o) => o.display_name).sort(),
      scope: "central"
    };
  } else {
    const mine = activeIds.includes(organizationId);
    instances = { total: mine ? 1 : 0, workspaces: mine ? [org?.display_name ?? "Este workspace"] : [], scope: "workspace" };
  }

  return NextResponse.json({ lines, instances }, {
    headers: { "Cache-Control": "private, no-store" }
  });
}
