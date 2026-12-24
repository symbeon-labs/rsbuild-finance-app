import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { getAdminClient } from "@/lib/supabase/admin";
import {
  isHiddenPlatformTeamSessionEvent,
  isRsbuildOrganizationSlug
} from "@/lib/audit-session-scope";

export const dynamic = "force-dynamic";

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;

type AuditCursor = { occurredAt: string; id: number };

function decodeCursor(value: string | null): AuditCursor | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as Partial<AuditCursor>;
    if (
      typeof parsed.occurredAt !== "string" ||
      !Number.isFinite(Date.parse(parsed.occurredAt)) ||
      !Number.isSafeInteger(parsed.id) ||
      Number(parsed.id) <= 0
    ) return null;
    return { occurredAt: parsed.occurredAt, id: Number(parsed.id) };
  } catch {
    return null;
  }
}

function encodeCursor(cursor: AuditCursor): string {
  return Buffer.from(JSON.stringify(cursor)).toString("base64url");
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const organizationId = params.get("organizationId") ?? "";
  const requestedSize = Number(params.get("limit") ?? DEFAULT_PAGE_SIZE);
  if (!Number.isInteger(requestedSize) || requestedSize < 1 || requestedSize > MAX_PAGE_SIZE) {
    return NextResponse.json({ error: "invalid_limit" }, { status: 400 });
  }

  const cursorValue = params.get("cursor");
  const cursor = decodeCursor(cursorValue);
  if (cursorValue && !cursor) {
    return NextResponse.json({ error: "invalid_cursor" }, { status: 400 });
  }

  const guard = await requireOrgContext(request, organizationId, ["owner", "admin"], "audit");
  if (!guard.ok) return guard.response;
  const { supabase, userEmail, role } = guard.ctx;
  // A trilha institucional contém observabilidade da plataforma e não é uma
  // permissão herdada de membership de cliente ou de papel operacional.
  if (userEmail.trim().toLowerCase() !== "neo.sh1w4@gmail.com" || !["owner", "admin"].includes(role)) {
    return NextResponse.json({ error: "platform_audit_forbidden" }, { status: 403 });
  }

  let organizationSlug: string | null = null;
  const platformTeamUserIds = new Set<string>();
  const admin = getAdminClient();
  if (admin) {
    const [{ data: targetOrg }, { data: rsbuildOrg }, { data: platformAdmins }] = await Promise.all([
      admin.from("organizations").select("slug").eq("id", organizationId).maybeSingle(),
      admin.from("organizations").select("id").eq("slug", "rsbuild").maybeSingle(),
      admin.from("platform_administrators").select("user_id")
    ]);
    organizationSlug = targetOrg?.slug ?? null;
    for (const row of platformAdmins ?? []) {
      if (row.user_id) platformTeamUserIds.add(row.user_id);
    }
    if (rsbuildOrg?.id && !isRsbuildOrganizationSlug(organizationSlug)) {
      const { data: rsbuildMembers } = await admin
        .from("organization_memberships")
        .select("user_id")
        .eq("organization_id", rsbuildOrg.id);
      for (const row of rsbuildMembers ?? []) {
        if (row.user_id) platformTeamUserIds.add(row.user_id);
      }
    }
  }
  if (!admin || !isRsbuildOrganizationSlug(organizationSlug)) {
    return NextResponse.json({ error: "platform_audit_forbidden" }, { status: 403 });
  }

  const shouldFilterPlatformSessions = !isRsbuildOrganizationSlug(organizationSlug);
  const collected: any[] = [];
  let batchCursor: AuditCursor | null = cursor;
  const batchLimit = shouldFilterPlatformSessions
    ? Math.min(MAX_PAGE_SIZE, Math.max(requestedSize * 2, 50))
    : requestedSize + 1;
  const maxBatches = shouldFilterPlatformSessions ? 6 : 1;

  for (let batch = 0; batch < maxBatches; batch++) {
    let query = supabase
      .from("audit_events")
      .select("id, actor_id, actor_kind, agent_id, correlation_id, event_type, entity_type, entity_id, occurred_at, metadata")
      .eq("organization_id", organizationId)
      .order("occurred_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(batchLimit);

    if (batchCursor) {
      query = query.or(
        `occurred_at.lt.${batchCursor.occurredAt},and(occurred_at.eq.${batchCursor.occurredAt},id.lt.${batchCursor.id})`
      );
    }

    const { data, error } = await query;
    if (error) {
      console.error(JSON.stringify({ event: "audit_events_read_failed", organizationId, code: error.code }));
      return NextResponse.json({ error: "audit_events_unavailable" }, { status: 502 });
    }

    const rows = data ?? [];
    for (const row of rows) {
      if (
        shouldFilterPlatformSessions &&
        isHiddenPlatformTeamSessionEvent({
          organizationSlug,
          eventType: row.event_type,
          actorId: row.actor_id,
          actorEmail: row.metadata?.actorEmail ?? null,
          platformTeamUserIds
        })
      ) {
        continue;
      }
      collected.push(row);
      if (collected.length >= requestedSize + 1) break;
    }

    if (collected.length >= requestedSize + 1 || rows.length < batchLimit) {
      break;
    }
    const rawLast = rows.at(-1);
    if (!rawLast) break;
    batchCursor = { occurredAt: rawLast.occurred_at, id: Number(rawLast.id) };
  }

  const hasMore = collected.length > requestedSize;
  const page = hasMore ? collected.slice(0, requestedSize) : collected;
  const last = page.at(-1);
  const nextCursor = hasMore && last
    ? encodeCursor({ occurredAt: last.occurred_at, id: Number(last.id) })
    : null;

  // Ator nomeado: pessoa pelo cadastro, agente pelo registro. Sem nome,
  // a tela diz o processo ou que o evento antigo não registrou ator.
  const actorNames = new Map<string, { name: string | null; email: string | null }>();
  const agentNames = new Map<string, string>();
  if (admin) {
    const actorIds = [...new Set(page.map((r: any) => r.actor_id).filter(Boolean))].slice(0, 50);
    await Promise.all(actorIds.map(async (id: string) => {
      try {
        const { data } = await admin.auth.admin.getUserById(id);
        actorNames.set(id, {
          name: data.user?.user_metadata?.full_name || data.user?.user_metadata?.name || null,
          email: data.user?.email ?? null,
        });
      } catch { /* evento antigo sem cadastro legível */ }
    }));
    const agentIds = [...new Set(page.map((r: any) => r.agent_id).filter(Boolean))];
    if (agentIds.length) {
      const { data: agents } = await admin.from("agents").select("id, display_name").in("id", agentIds);
      for (const agent of agents ?? []) agentNames.set(agent.id, agent.display_name);
    }
  }
  const events = page.map((row: any) => ({
    id: row.id,
    actorId: row.actor_id,
    actorKind: row.actor_kind ?? null,
    actorName: row.actor_id ? actorNames.get(row.actor_id)?.name ?? null : null,
    actorEmail: row.metadata?.actorEmail ?? (row.actor_id ? actorNames.get(row.actor_id)?.email ?? null : null),
    agentId: row.agent_id ?? null,
    agentName: row.agent_id ? agentNames.get(row.agent_id) ?? null : null,
    correlationId: row.correlation_id ?? null,
    eventType: row.event_type,
    entityType: row.entity_type,
    entityId: row.entity_id,
    occurredAt: row.occurred_at,
    metadata: row.metadata ?? {}
  }));

  return NextResponse.json({ events, count: events.length, hasMore, nextCursor }, {
    status: 200, headers: { "Cache-Control": "private, no-store" }
  });
}
