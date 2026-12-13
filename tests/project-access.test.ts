import test from "node:test";
import assert from "node:assert/strict";
import { canContributeToProject } from "../lib/project-access";

test("project access: platform administrator can contribute across visible portfolio", () => {
  assert.equal(canContributeToProject({ platformAdministrator: true, organizationRole: "viewer" }), true);
});

test("project access: RSBUILD owner and admin retain portfolio contribution authority", () => {
  assert.equal(canContributeToProject({ organizationRole: "owner" }), true);
  assert.equal(canContributeToProject({ organizationRole: "admin" }), true);
});

test("project access: operator does not inherit contribution from organization membership", () => {
  assert.equal(canContributeToProject({ organizationRole: "operator" }), false);
});

test("project access: direct contributor grant enables only that project's contribution", () => {
  assert.equal(canContributeToProject({ organizationRole: "operator", directAccessLevel: "contributor" }), true);
  assert.equal(canContributeToProject({ organizationRole: "operator", directAccessLevel: "viewer" }), false);
});

test("project access: organization contributor grant enables contribution to its granted project", () => {
  assert.equal(canContributeToProject({ organizationRole: "operator", organizationAccessLevel: "contributor" }), true);
  assert.equal(canContributeToProject({ organizationRole: "operator", organizationAccessLevel: "viewer" }), false);
});

test("project access: absent, invalid or viewer grants fail closed", () => {
  assert.equal(canContributeToProject({ organizationRole: "viewer" }), false);
  assert.equal(canContributeToProject({ organizationRole: "operator", directAccessLevel: "admin" }), false);
  assert.equal(canContributeToProject({ organizationRole: "operator", directAccessLevel: "viewer", organizationAccessLevel: "viewer" }), false);
});
