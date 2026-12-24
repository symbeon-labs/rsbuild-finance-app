import assert from "node:assert/strict";
import test from "node:test";
import { decideRubiAuditMcpCall, hasAuditMcpCapability } from "../lib/rubi-audit-mcp.js";

const ok = { isPlatformAdmin: true, hasCapability: true, tool: "audit.aggregates", callsToday: 0 };
test("porta MCP auditoria: fail-closed, cliente recusado, escrita recusada, teto", () => {
  assert.equal(decideRubiAuditMcpCall(ok).allowed, true);
  assert.equal(decideRubiAuditMcpCall({ ...ok, isPlatformAdmin: false }).refusal, "client_refused");
  assert.equal(decideRubiAuditMcpCall({ ...ok, hasCapability: false }).refusal, "capability_missing");
  assert.equal(decideRubiAuditMcpCall({ ...ok, tool: "write.settle" }).refusal, "write_refused");
  assert.equal(decideRubiAuditMcpCall({ ...ok, tool: "audit.raw" }).refusal, "unknown_tool");
  assert.equal(decideRubiAuditMcpCall({ ...ok, callsToday: 100 }).refusal, "daily_limit");
});
test("capability só em concessão ativa não expirada", () => {
  assert.equal(hasAuditMcpCapability([{ status: "active", expires_at: "2027-03-19T00:00:00Z", daily_token_budget: 200000, capabilities: ["rubi_audit_mcp_read"] }]), true);
  assert.equal(hasAuditMcpCapability([{ status: "active", expires_at: "2020-01-01", capabilities: ["rubi_audit_mcp_read"] }]), false);
  assert.equal(hasAuditMcpCapability([{ status: "active", expires_at: "2027-03-19T00:00:00Z", daily_token_budget: 200000, capabilities: ["ler_acessos_auditoria"] }]), false);
});
