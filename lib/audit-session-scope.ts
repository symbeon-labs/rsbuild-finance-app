const SESSION_AUDIT_EVENT_TYPES = new Set([
  "session.login",
  "session.logout",
  "account.password_changed"
]);

const PLATFORM_DEVELOPER_EMAILS = new Set(["neo.sh1w4@gmail.com"]);

export function isSessionAuditEventType(eventType?: string | null): boolean {
  if (!eventType) return false;
  return SESSION_AUDIT_EVENT_TYPES.has(eventType.trim().toLowerCase());
}

export function isRsbuildOrganizationSlug(slug?: string | null): boolean {
  return slug?.trim().toLowerCase() === "rsbuild";
}

/**
 * Decides whether a session audit event (`session.login`, `session.logout`, `account.password_changed`)
 * should be persisted into `organizationId`.
 *
 * Platform team members (platform admins and RSBUILD Holding members) keep session telemetry
 * strictly inside `rsbuild` so routine QA/production verification logins do not clutter client trails.
 */
export function shouldRecordSessionEventForOrganization(params: {
  organizationId: string;
  organizationSlug?: string | null;
  isPlatformTeamMember: boolean;
  rsbuildOrganizationId?: string | null;
}): boolean {
  if (!params.isPlatformTeamMember) return true;
  if (isRsbuildOrganizationSlug(params.organizationSlug)) return true;
  if (params.rsbuildOrganizationId && params.organizationId === params.rsbuildOrganizationId) return true;
  return false;
}

/**
 * Decides whether an existing `audit_events` row should be hidden when reading
 * a workspace audit trail outside the RSBUILD Holding organization.
 *
 * Only routine session lifecycle events emitted by RSBUILD platform team accounts
 * are hidden from non-`rsbuild` trails; business/financial mutations always stay visible.
 */
export function isHiddenPlatformTeamSessionEvent(params: {
  organizationSlug?: string | null;
  eventType?: string | null;
  actorId?: string | null;
  actorEmail?: string | null;
  platformTeamUserIds: ReadonlySet<string>;
}): boolean {
  if (isRsbuildOrganizationSlug(params.organizationSlug)) return false;
  if (!isSessionAuditEventType(params.eventType)) return false;

  if (params.actorId && params.platformTeamUserIds.has(params.actorId)) {
    return true;
  }
  const normalizedEmail = params.actorEmail?.trim().toLowerCase() ?? "";
  return normalizedEmail !== "" && PLATFORM_DEVELOPER_EMAILS.has(normalizedEmail);
}
