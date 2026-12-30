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
import { buildGovernanceSummary } from "@/lib/rubi-governance";
import { whatsappConfigStatus } from "@/lib/rubi-whatsapp-config";
import { reconciledCounts } from "@/lib/reconciled-counter-server";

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

  // Caixinha oculta: bastidor daquele workspace só para papel RSBUILD
  // (owner/admin da organização rsbuild). Cliente nunca vê existência:
  // sem papel, a resposta nem carrega o campo. Fail-closed em erro.
  let isPlatformAdmin = false;
  try {
    const { data: platformMembership } = await admin
      .from("organization_memberships")
      .select("role, organizations!inner(slug)")
      .eq("user_id", guard.ctx.userId)
      .in("role", ["owner", "admin"])
      .eq("organizations.slug", "rsbuild")
      .maybeSingle();
    isPlatformAdmin = Boolean(platformMembership);
  } catch { isPlatformAdmin = false; }
  const wantsBackstage = new URL(request.url).searchParams.get("backstage") === "1";
  const backstage = isPlatformAdmin && !isCentral && wantsBackstage;
  if (backstage) {
    // Acesso ao bastidor é auditado no workspace observado.
    await admin.from("audit_events").insert({
      organization_id: organizationId, actor_id: guard.ctx.userId,
      event_type: "rubi.backstage.viewed", entity_type: "rubi_backstage",
      entity_id: null, metadata: { scope: "governance_drawer", executes: false },
      actor_kind: "user"
    });
  }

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
      // Contador único (lote 4): decisão ativa ∪ status ∪ agregado —
      // antes a transparência contava só status e perdia agregados e
      // decisões sem status sincronizado.
      const counts = await reconciledCounts(admin as never, organizationId);
      const facts: RubiRoutineFacts = {
        pendingMovements: counts.pending,
        reconciledMovements: counts.reconciled,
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

  const [auditRes, proposalsRes, grantsRes, reconRes] = await Promise.all([
    admin.from("audit_events")
      .select("id, event_type, occurred_at, metadata")
      .eq("organization_id", organizationId)
      .or("event_type.like.rubi.%,event_type.like.intelligence.%,event_type.eq.integration.omie_titles_synced,event_type.eq.integration.omie_sync_failed")
      .order("occurred_at", { ascending: false })
      .limit(40),
    admin.from("agent_action_proposals")
      .select("id, status, requested_at, decided_at, decided_by, title, action_type, executed_at")
      .eq("organization_id", organizationId)
      .order("requested_at", { ascending: false })
      .limit(15),
    admin.from("agent_organization_grants")
      .select("organization_id, status, expires_at, daily_token_budget, capabilities")
      .eq("status", "active")
      .limit(500),
    // Aprovações humanas de conciliação: o histórico não é só proposta
    // da Rubi — decisão aprovada na mesa também é aprovação registrada.
    admin.from("audit_events")
      .select("event_type, occurred_at, actor_id, metadata")
      .eq("organization_id", organizationId)
      .in("event_type", ["reconciliation.decision", "reconciliation.aggregate_acknowledged", "manual_settlement.created"])
      .order("occurred_at", { ascending: false })
      .limit(1000)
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

  // Nome de quem decidiu, para o histórico de aprovações.
  const deciderIds = [...new Set([
    ...(proposalsRes.data ?? []).map((p: any) => p.decided_by),
    ...(reconRes.data ?? []).map((a: any) => a.actor_id)
  ].filter(Boolean))].slice(0, 20);
  const deciderNames = new Map<string, string>();
  await Promise.all(deciderIds.map(async (id: string) => {
    try {
      const { data } = await admin.auth.admin.getUserById(id);
      const name = data.user?.user_metadata?.full_name || data.user?.user_metadata?.name;
      if (name) deciderNames.set(id, String(name));
    } catch { /* sem nome, o histórico diz "pessoa da equipe" */ }
  }));
  const proposalsWithNames = (proposalsRes.data ?? []).map((p: any) => ({
    ...p, decided_by_name: p.decided_by ? deciderNames.get(p.decided_by) ?? null : null
  }));

  const reconItems = (a: any) => {
    const n = a.metadata?.insertedCount ?? a.metadata?.count ?? 1;
    return typeof n === "number" && n > 0 ? n : 1;
  };
  const reconLabel = (a: any) => a.event_type === "reconciliation.aggregate_acknowledged"
    ? "Agregados reconhecidos"
    : a.event_type === "manual_settlement.created" ? "Baixa manual aprovada" : "Decisões de conciliação aprovadas";
  // Contagens reais dedicadas: janela de 40 eventos não decide número
  // da Caixinha (consumo/despertar somem da janela e viram zero falso).
  const countWhere = async (table: string, apply: (q: any) => any) => {
    const { count } = await apply(admin.from(table).select("id", { count: "exact", head: true }));
    return count ?? 0;
  };
  const [pendingCount, auditTotal, escalationCount, syncEvents, lastWakeRes, centralOrg, lastCheckRes, memDecisions, memProposals, memObservations, memRecent] = await Promise.all([
    countWhere("agent_action_proposals", (q) => q.eq("organization_id", organizationId).eq("status", "pending")),
    countWhere("audit_events", (q) => q.eq("organization_id", organizationId)),
    countWhere("audit_events", (q) => q.eq("organization_id", organizationId).like("event_type", "%escalation%")),
    admin.from("audit_events").select("metadata").eq("organization_id", organizationId)
      .eq("event_type", "integration.omie_titles_synced").order("occurred_at", { ascending: false }).limit(200),
    admin.from("audit_events").select("occurred_at").eq("organization_id", organizationId)
      .like("event_type", "%.wake").order("occurred_at", { ascending: false }).limit(1).maybeSingle(),
    admin.from("organizations").select("id").eq("slug", "rsbuild").maybeSingle(),
    admin.from("audit_events").select("occurred_at").eq("organization_id", organizationId)
      .eq("event_type", RUBI_ROUTINE_EVENT).order("occurred_at", { ascending: false }).limit(1).maybeSingle(),
    countWhere("reconciliation_decisions", (q) => q.eq("organization_id", organizationId)),
    countWhere("agent_action_proposals", (q) => q.eq("organization_id", organizationId)),
    countWhere("audit_events", (q) => q.eq("organization_id", organizationId).like("event_type", "rubi.%")),
    admin.from("reconciliation_decisions").select("created_at, decision_type")
      .eq("organization_id", organizationId).order("created_at", { ascending: false }).limit(5)
  ]);
  let centralWakeAt: string | null = null; let centralPending = 0;
  const centralId = centralOrg.data?.id;
  if (backstage && centralId) {
    const [w, c] = await Promise.all([
      admin.from("audit_events").select("occurred_at").eq("organization_id", centralId)
        .eq("event_type", "rubi.mother.wake").order("occurred_at", { ascending: false }).limit(1).maybeSingle(),
      countWhere("agent_action_proposals", (q) => q.eq("organization_id", centralId).eq("status", "pending"))
    ]);
    centralWakeAt = w.data?.occurred_at ?? null; centralPending = c;
  }
  const syncRows = syncEvents.data ?? [];
  // DPO real do workspace. Tabela ainda não aplicada = indisponível
  // declarado, nunca contato presumido.
  let privacy: { available: boolean; controllerName: string | null; dpoName: string | null; dpoEmail: string | null } =
    { available: false, controllerName: null, dpoName: null, dpoEmail: null };
  try {
    const { data: settings, error: settingsError } = await admin
      .from("organization_privacy_settings")
      .select("controller_name, dpo_name, dpo_email")
      .eq("organization_id", organizationId).maybeSingle();
    if (!settingsError) {
      privacy = {
        available: true,
        controllerName: settings?.controller_name ?? null,
        dpoName: settings?.dpo_name ?? null,
        dpoEmail: settings?.dpo_email ?? null,
      };
    }
  } catch { /* mantém indisponível declarado */ }
  const governance = buildGovernanceSummary({
    organizationId, isCentral: isCentral || backstage, backstage,
    realCounts: {
      pendingProposals: pendingCount, auditTotal, escalations: escalationCount,
      syncs: syncRows.length,
      omieCalls: syncRows.reduce((sum: number, a: any) => sum + (typeof a.metadata?.omieCalls?.calls === "number" ? a.metadata.omieCalls.calls : 0), 0),
      lastWakeAt: lastWakeRes.data?.occurred_at ?? null, lastCheckAt: lastCheckRes.data?.occurred_at ?? null, centralWakeAt, centralPending
    },
    memory: {
      total: memDecisions + memProposals + memObservations,
      decisions: memDecisions, proposals: memProposals, observations: memObservations,
      recent: (memRecent.data ?? []).map((r: any) => ({
        occurred_at: r.created_at,
        label: r.decision_type === "unmatch" ? "Conciliação desfeita pelo operador" : "Decisão de conciliação registrada"
      }))
    },
    whatsapp: (() => {
      const status = whatsappConfigStatus(process.env, !isPlatformAdmin);
      return { locked: status.locked, connected: status.connected,
        piecesPresent: status.pieces.filter((piece) => piece.present).length, piecesTotal: status.pieces.length };
    })(),
    privacy,
    grants: grantsRes.data ?? [],
    proposals: proposalsWithNames,
    audit: auditRes.data ?? [],
    instances,
    reconciliationApprovals: {
      totalItems: (reconRes.data ?? []).reduce((sum: number, a: any) => sum + reconItems(a), 0),
      recent: (reconRes.data ?? []).slice(0, 5).map((a: any) => ({
        occurred_at: a.occurred_at,
        actor_name: a.actor_id ? deciderNames.get(a.actor_id) ?? null : null,
        label: reconLabel(a),
        items: reconItems(a)
      }))
    }
  });

  return NextResponse.json({
    lines, instances, governance,
    ...(isPlatformAdmin && !isCentral ? { backstageAvailable: true } : {})
  }, {
    headers: { "Cache-Control": "private, no-store" }
  });
}
