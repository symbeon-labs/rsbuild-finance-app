import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { shouldRecordSessionEventForOrganization } from "@/lib/audit-session-scope";

export interface AuditEventInput {
  organizationId: string;
  actorId?: string | null;
  actorEmail?: string | null;
  eventType: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  actorKind?: "user" | "agent" | "system";
  agentId?: string | null;
  correlationId?: string | null;
}

/**
 * Grava um evento em audit_events via service role.
 * Service role é necessário porque eventos de negação (access.denied)
 * são emitidos por usuários sem membership — o RLS de insert não os cobriria.
 * Nunca lança exceção: falha de auditoria não pode derrubar a operação.
 */
export async function recordAuditEvent(input: AuditEventInput): Promise<void> {
  try {
    const admin = createAdminClient();
    const { error } = await admin.from("audit_events").insert({
      organization_id: input.organizationId,
      actor_id: input.actorId ?? null,
      event_type: input.eventType,
      entity_type: input.entityType,
      entity_id: input.entityId ?? null,
      actor_kind: input.actorKind ?? (input.actorId ? "user" : "system"),
      agent_id: input.agentId ?? null,
      correlation_id: input.correlationId ?? null,
      metadata: {
        ...(input.metadata ?? {}),
        ...(input.actorEmail ? { actorEmail: input.actorEmail } : {})
      }
    });
    if (error) {
      console.error(JSON.stringify({
        event: "audit_write_failed",
        organizationId: input.organizationId,
        eventType: input.eventType,
        code: error.code
      }));
    }
  } catch (err) {
    console.error(JSON.stringify({
      event: "audit_write_exception",
      organizationId: input.organizationId,
      eventType: input.eventType,
      error: err instanceof Error ? err.message : "unknown"
    }));
  }
}

/**
 * Registra session.login / session.logout em audit_events para cada
 * organização da qual o usuário é membro. Contas da equipe RSBUILD
 * mantêm registros rotineiros de sessão isolados na organização `rsbuild`.
 */
export async function recordSessionEvent(input: {
  userId: string;
  userEmail?: string | null;
  eventType: "session.login" | "session.logout" | "account.password_changed";
  metadata?: Record<string, unknown>;
}): Promise<void> {
  try {
    const admin = createAdminClient();
    const [{ data: memberships, error }, { data: rsbuildOrg }, { data: platformAdminRow }] = await Promise.all([
      admin
        .from("organization_memberships")
        .select("organization_id")
        .eq("user_id", input.userId),
      admin
        .from("organizations")
        .select("id, slug")
        .eq("slug", "rsbuild")
        .maybeSingle(),
      admin
        .from("platform_administrators")
        .select("user_id")
        .eq("user_id", input.userId)
        .maybeSingle()
    ]);

    if (error) {
      console.error(JSON.stringify({
        event: "session_audit_membership_failed",
        userId: input.userId,
        code: error.code
      }));
      return;
    }

    const rsbuildOrgId = rsbuildOrg?.id ?? null;
    const isPlatformTeamMember = Boolean(
      platformAdminRow ||
      (rsbuildOrgId && (memberships ?? []).some((m) => m.organization_id === rsbuildOrgId))
    );

    const targetMemberships = (memberships ?? []).filter((membership) =>
      shouldRecordSessionEventForOrganization({
        organizationId: membership.organization_id,
        isPlatformTeamMember,
        rsbuildOrganizationId: rsbuildOrgId
      })
    );

    for (const membership of targetMemberships) {
      await recordAuditEvent({
        organizationId: membership.organization_id,
        actorId: input.userId,
        actorEmail: input.userEmail ?? null,
        eventType: input.eventType,
        entityType: input.eventType === "account.password_changed" ? "account" : "session",
        metadata: input.metadata ?? {}
      });
    }
  } catch (err) {
    console.error(JSON.stringify({
      event: "session_audit_exception",
      userId: input.userId,
      eventType: input.eventType,
      error: err instanceof Error ? err.message : "unknown"
    }));
  }
}
