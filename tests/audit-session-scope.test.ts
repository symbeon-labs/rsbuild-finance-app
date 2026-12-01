import assert from "node:assert/strict";
import test from "node:test";
import {
  isHiddenPlatformTeamSessionEvent,
  isRsbuildOrganizationSlug,
  shouldRecordSessionEventForOrganization
} from "../lib/audit-session-scope";

test("RSBUILD platform team session events record only in rsbuild, never in client workspaces", () => {
  assert.equal(
    shouldRecordSessionEventForOrganization({
      organizationId: "org-rsbuild",
      organizationSlug: "rsbuild",
      isPlatformTeamMember: true,
      rsbuildOrganizationId: "org-rsbuild"
    }),
    true
  );

  assert.equal(
    shouldRecordSessionEventForOrganization({
      organizationId: "org-mundo-sabor",
      organizationSlug: "mundo_sabor",
      isPlatformTeamMember: true,
      rsbuildOrganizationId: "org-rsbuild"
    }),
    false
  );

  assert.equal(
    shouldRecordSessionEventForOrganization({
      organizationId: "org-mundo-sabor",
      organizationSlug: "mundo_sabor",
      isPlatformTeamMember: false,
      rsbuildOrganizationId: "org-rsbuild"
    }),
    true
  );
});

test("Client audit trail hides historical platform team session logins while keeping rsbuild visible", () => {
  const platformIds = new Set(["user-neo", "user-flavio", "user-vitor"]);

  assert.equal(
    isHiddenPlatformTeamSessionEvent({
      organizationSlug: "mundo_sabor",
      eventType: "session.login",
      actorId: "user-neo",
      actorEmail: "neo.sh1w4@gmail.com",
      platformTeamUserIds: platformIds
    }),
    true
  );

  assert.equal(
    isHiddenPlatformTeamSessionEvent({
      organizationSlug: "mundo_sabor",
      eventType: "session.logout",
      actorId: "user-vitor",
      actorEmail: "vitorhughes1@gmail.com",
      platformTeamUserIds: platformIds
    }),
    true
  );

  // Client user logins remain visible
  assert.equal(
    isHiddenPlatformTeamSessionEvent({
      organizationSlug: "mundo_sabor",
      eventType: "session.login",
      actorId: "user-financeiro",
      actorEmail: "financeiro@mundodosabor.com",
      platformTeamUserIds: platformIds
    }),
    false
  );

  // Operational/governance mutations by platform team stay visible for auditability
  assert.equal(
    isHiddenPlatformTeamSessionEvent({
      organizationSlug: "mundo_sabor",
      eventType: "member.provisioned",
      actorId: "user-neo",
      actorEmail: "neo.sh1w4@gmail.com",
      platformTeamUserIds: platformIds
    }),
    false
  );

  // Inside rsbuild Holding, platform team logins remain visible
  assert.equal(isRsbuildOrganizationSlug("rsbuild"), true);
  assert.equal(
    isHiddenPlatformTeamSessionEvent({
      organizationSlug: "rsbuild",
      eventType: "session.login",
      actorId: "user-neo",
      actorEmail: "neo.sh1w4@gmail.com",
      platformTeamUserIds: platformIds
    }),
    false
  );
});
