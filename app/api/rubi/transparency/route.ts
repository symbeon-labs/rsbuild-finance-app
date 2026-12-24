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
import { RUBI_ROUTINE_EVENT, routineCheckDue, type RubiRoutineFacts } from "@/lib/rubi-routines";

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

  // Rotina real da Rubi: quando o intervalo vence, ela executa a
  // verificação determinística do workspace e REGISTRA na auditoria —
  // é esse registro que sobe no painel, sem simulação e sem esperar
  // algo acontecer. Falha da rotina nunca derruba o terminal.
  try {
    const { data: lastRoutine } = await admin.from("audit_events")
      .select("occurred_at").eq("organization_id", organizationId)
      .eq("event_type", RUBI_ROUTINE_EVENT)
      .order("occurred_at", { ascending: false }).limit(1).maybeSingle();
    if (routineCheckDue(lastRoutine?.occurred_at ?? null)) {
      const count = async (table: string, apply: (q: any) => any) => {
        const { count: total, error } = await apply(
          admin.from(table).select("id", { count: "exact", head: true }).eq("organization_id", organizationId)
        );
        if (error) throw error;
        return total ?? 0;
      };
      const facts: RubiRoutineFacts = {
        pendingMovements: await count("financial_records", (q) => q.eq("status", "pendente")),
        reconciledMovements: await count("financial_records", (q) => q.eq("status", "conciliado")),
        pendingProposals: await count("agent_action_proposals", (q) => q.eq("status", "pending")),
        documentsToReview: await count("organization_documents", (q) => q.neq("status", "accepted"))
      };
      await admin.from("audit_events").insert({
        organization_id: organizationId, actor_id: null,
        event_type: RUBI_ROUTINE_EVENT, entity_type: "rubi_routine",
        entity_id: null,
        metadata: { ...facts, executes: false },
        actor_kind: "agent"
      });
    }
  } catch {
    // Sem registro inventado: se a verificação falhar, o painel segue
    // mostrando só o que já estava registrado de verdade.
  }

  const [auditRes, proposalsRes, grantsRes] = await Promise.all([
    admin.from("audit_events")
      .select("id, event_type, occurred_at, metadata")
      .eq("organization_id", organizationId)
      .or("event_type.like.rubi.%,event_type.like.intelligence.%,event_type.eq.integration.omie_titles_synced,event_type.eq.integration.omie_sync_failed")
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
