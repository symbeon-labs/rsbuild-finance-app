import test from "node:test";
import assert from "node:assert/strict";
import {
  canAdministerOrganization,
  canAdministerPlatform,
  canEnterOrganizationWorkspace,
  canManageOrganizationInvitations,
  canManageCapabilityLicenses,
  isCapabilityUsable,
  resolveOrganizationEnvironment
} from "../lib/platform-authorization";

test("organization owner administers its organization, not the platform", () => {
  assert.equal(canAdministerOrganization("owner"), true);
  assert.equal(canAdministerPlatform({ platformAdministrator: false }), false);
  assert.equal(canManageCapabilityLicenses({ platformAdministrator: false }), false);
});

test("organization admin does not receive platform privileges", () => {
  assert.equal(canAdministerOrganization("admin"), true);
  assert.equal(canAdministerPlatform({ platformAdministrator: false }), false);
});

test("RSBUILD organization admins can enter the RSBUILD workspace without platform authority", () => {
  assert.equal(canEnterOrganizationWorkspace({ organizationSlug: "rsbuild", organizationRole: "admin", platformAdministrator: false }), true);
  assert.equal(canEnterOrganizationWorkspace({ organizationSlug: "rsbuild", organizationRole: "owner", platformAdministrator: false }), true);
  assert.equal(canEnterOrganizationWorkspace({ organizationSlug: "rsbuild", organizationRole: "viewer", platformAdministrator: false }), false);
  assert.equal(canAdministerPlatform({ platformAdministrator: false }), false);
});

test("client organization memberships do not grant entry to the RSBUILD workspace", () => {
  assert.equal(canEnterOrganizationWorkspace({ organizationSlug: "rsbuild", organizationRole: null, platformAdministrator: false }), false);
  assert.equal(canEnterOrganizationWorkspace({ organizationSlug: "mundo_sabor_qa", organizationRole: "operator", platformAdministrator: false }), true);
});

test("only explicit platform grant enables platform administration", () => {
  assert.equal(canAdministerPlatform({ platformAdministrator: true }), true);
  assert.equal(canManageCapabilityLicenses({ platformAdministrator: true }), true);
});

test("capability requires granted license, active implementation and environment scope", () => {
  const base = {
    licenseStatus: "granted" as const,
    operationalStatus: "active" as const,
    environment: "qa" as const,
    entitledEnvironments: ["qa"] as ("qa" | "sandbox" | "production")[]
  };
  assert.equal(isCapabilityUsable(base), true);
  assert.equal(isCapabilityUsable({ ...base, environment: "production" }), false);
  assert.equal(isCapabilityUsable({ ...base, licenseStatus: "suspended" }), false);
  assert.equal(isCapabilityUsable({ ...base, operationalStatus: "in_development" }), false);
  assert.equal(isCapabilityUsable({ ...base, expiresAt: "2020-01-01T00:00:00.000Z", now: new Date("2026-11-18T12:00:00.000Z") }), false);
  assert.equal(isCapabilityUsable({ ...base, expiresAt: "not-a-date", now: new Date("2026-11-18T12:00:00.000Z") }), false);
  assert.equal(isCapabilityUsable({ ...base, expiresAt: "2027-01-01T00:00:00.000Z", now: new Date("2026-11-18T12:00:00.000Z") }), true);
});


test("legacy slug resolver remains informational; execution authorization uses provisioned organization environment", () => {
  assert.equal(resolveOrganizationEnvironment("mundo_sabor_qa"), "qa");
  assert.equal(resolveOrganizationEnvironment("hub_acai_qa"), "qa");
  assert.equal(resolveOrganizationEnvironment("rsbuild_qa_alpha"), "qa");
  assert.equal(resolveOrganizationEnvironment("mundo_sabor"), "production");
  assert.equal(resolveOrganizationEnvironment("hub_acai"), "production");
});


test("RSBUILD workspace invitations are Platform Admin only", () => {
  assert.equal(canManageOrganizationInvitations({ organizationSlug: "rsbuild", organizationRole: "admin", platformAdministrator: false }), false);
  assert.equal(canManageOrganizationInvitations({ organizationSlug: "rsbuild", organizationRole: "owner", platformAdministrator: false }), false);
  assert.equal(canManageOrganizationInvitations({ organizationSlug: "rsbuild", organizationRole: "operator", platformAdministrator: false }), false);
  assert.equal(canManageOrganizationInvitations({ organizationSlug: "rsbuild", organizationRole: "owner", platformAdministrator: true }), true);
});

test("client organization owner/admin keep inviting into their own company", () => {
  assert.equal(canManageOrganizationInvitations({ organizationSlug: "mundo_sabor_qa", organizationRole: "admin", platformAdministrator: false }), true);
  assert.equal(canManageOrganizationInvitations({ organizationSlug: "mundo_sabor", organizationRole: "owner", platformAdministrator: false }), true);
  assert.equal(canManageOrganizationInvitations({ organizationSlug: "mundo_sabor", organizationRole: "viewer", platformAdministrator: false }), false);
  assert.equal(canManageOrganizationInvitations({ organizationSlug: "contart", organizationRole: null, platformAdministrator: true }), true);
});
