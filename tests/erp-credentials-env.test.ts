import assert from "node:assert/strict";
import test from "node:test";
import { resolveOrgScopedOmieCredentialsFromEnv } from "../lib/erp-credentials-env";

const organizationId = "a0f00000-0000-4000-8000-000000000001";
const suffix = organizationId.toUpperCase().replace(/-/g, "_");

test("does not inherit process-wide Omie credentials when tenant-scoped values are absent", () => {
  assert.equal(resolveOrgScopedOmieCredentialsFromEnv(organizationId, {
    OMIE_APP_KEY: "global-key",
    OMIE_APP_SECRET: "global-secret"
  }), null);
});

test("resolves only the matching organization's environment credentials", () => {
  assert.deepEqual(resolveOrgScopedOmieCredentialsFromEnv(organizationId, {
    [`OMIE_APP_KEY_${suffix}`]: "tenant-key",
    [`OMIE_APP_SECRET_${suffix}`]: "tenant-secret",
    OMIE_APP_KEY: "global-key",
    OMIE_APP_SECRET: "global-secret"
  }), { appKey: "tenant-key", appSecret: "tenant-secret" });
});

test("does not use credentials scoped to a different organization", () => {
  assert.equal(resolveOrgScopedOmieCredentialsFromEnv(organizationId, {
    OMIE_APP_KEY_A0F00000_0000_4000_8000_000000000002: "other-key",
    OMIE_APP_SECRET_A0F00000_0000_4000_8000_000000000002: "other-secret"
  }), null);
});

test("rejects malformed organization identifiers", () => {
  assert.equal(resolveOrgScopedOmieCredentialsFromEnv("not-a-uuid", {
    OMIE_APP_KEY_NOT_A_UUID: "key",
    OMIE_APP_SECRET_NOT_A_UUID: "secret"
  }), null);
});
