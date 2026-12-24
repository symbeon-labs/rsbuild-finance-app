import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canTransitionDelegation, validateDelegationScope, validateDeliveryEvidence } from "../lib/sprint-delegation";

const valid = {
  objective: "Homologar lote no QA", workspaceOrganizationId: "550e8400-e29b-41d4-a716-446655440002",
  allowed: "Ler QA e propor", forbidden: "Baixar título; tocar operacional",
  dueDate: "2026-12-31", doneCriteria: "PR verde + prova em tela registrada",
  agentKind: "external_agent", agentLabel: "Muse"
};

test("escopo fechado exige objetivo, workspace, pode/não pode e critério", () => {
  assert.equal(validateDelegationScope(valid), null);
  assert.equal(validateDelegationScope({ ...valid, forbidden: " " }), "forbidden_required");
  assert.equal(validateDelegationScope({ ...valid, doneCriteria: "" }), "done_criteria_required");
  assert.equal(validateDelegationScope({ ...valid, agentLabel: "" }), "agent_label_required");
  assert.equal(validateDelegationScope({ ...valid, workspaceOrganizationId: "x" }), "workspace_required");
});

test("aprovado não é executado e entregue não é aceito", () => {
  assert.equal(canTransitionDelegation("proposed", "active"), false);
  assert.equal(canTransitionDelegation("proposed", "approved"), true);
  assert.equal(canTransitionDelegation("approved", "delivered"), false);
  assert.equal(canTransitionDelegation("active", "delivered"), true);
  assert.equal(canTransitionDelegation("delivered", "accepted"), true);
  assert.equal(canTransitionDelegation("accepted", "active"), false);
  assert.equal(canTransitionDelegation("active", "escalated"), true);
});

test("entrega exige evidência", () => {
  assert.equal(validateDeliveryEvidence(""), "evidence_required");
  assert.equal(validateDeliveryEvidence("PR #407 checks verdes"), null);
});

test("rota trava autoaprovação e migration é fail-closed", () => {
  const route = readFileSync("app/api/projects/[projectId]/sprints/[sprintId]/delegations/route.ts", "utf8");
  assert.match(route, /proposer_cannot_approve/);
  assert.match(route, /sprint_delegation\./);
  const migration = readFileSync("supabase/migrations/20270107000000_sprint_delegations.sql", "utf8");
  assert.match(migration, /enable row level security/);
  assert.match(migration, /revoke all .* from anon, authenticated/);
});
