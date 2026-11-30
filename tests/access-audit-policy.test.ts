import test from "node:test";
import assert from "node:assert/strict";
import { shouldRecordAccessDenial } from "../lib/api/access-audit-policy";

test("módulo não contratado não vira incidente de auditoria", () => {
  assert.equal(shouldRecordAccessDenial("capability_not_entitled"), false);
});

test("negação de organização e papel insuficiente continuam auditados", () => {
  assert.equal(shouldRecordAccessDenial("organization_access_denied"), true);
  assert.equal(shouldRecordAccessDenial("insufficient_role"), true);
});
