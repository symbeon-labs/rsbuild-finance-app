import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { rubiCentralState, rubiExpressionFromChain, rubiPanelAttention, rubiPanelLine } from "../lib/rubi-panel-status";
import { buildReasoningChain } from "../lib/rubi-reasoning-chain";

test("central aguardando só com pendência real", () => {
  assert.equal(rubiCentralState({ unreadNotifications: 0, pendingProposals: 0 }), "observando");
  assert.equal(rubiCentralState({ unreadNotifications: 2, pendingProposals: 0 }), "aguardando");
  assert.equal(rubiCentralState({ unreadNotifications: null, pendingProposals: null }), "observando");
  assert.equal(rubiPanelAttention({ unreadNotifications: null, pendingProposals: null }), null);
  assert.match(rubiPanelLine({ unreadNotifications: 1, pendingProposals: 3 }), /3 propostas aguardando/);
});

test("central conecta ao painel e painel volta à central", () => {
  const tower = readFileSync("app/workspaces/control-tower-workspace.tsx", "utf8");
  const admin = readFileSync("app/components/ai/pet-notifications-admin.tsx", "utf8");
  assert.match(tower, /onCenterClick=\{\(\) => navigateTo\("notificacoes"\)\}/);
  assert.match(tower, /badge: rubiAttention/);
  assert.match(tower, /pet_notifications/);
  assert.match(tower, /agent_action_proposals/);
  assert.match(admin, /Voltar à Central/);
});

test("tilt leve e gota discreta", () => {
  const center = readFileSync("app/components/ai/rubi-command-center.tsx", "utf8");
  const css = readFileSync("app/components/ai/assistant-motion.css", "utf8");
  const presence = readFileSync("app/components/ai/rubi-presence.tsx", "utf8");
  assert.match(center, /onPointerMove/);
  assert.match(css, /rotateX\(var\(--rubi-tilt-x\)\) rotateY/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.doesNotMatch(presence, /fill="#7a1226"/);
});

test("expressão da mãe nasce da cadeia real, nunca de hover", () => {
  const now = new Date("2026-12-23T23:33:00-03:00");
  const decided = buildReasoningChain({
    lastWakeAt: "2026-12-23T23:10:00-03:00", lastOutcome: "proposal_created",
    lastProposalStatus: "approved", pendingProposals: 0, nextWakeAt: null, now
  });
  assert.equal(rubiExpressionFromChain(decided, { unreadNotifications: 0, pendingProposals: 0 }), "observando"); // concluído transitório, cadeia antiga não prende
  const queue = buildReasoningChain({
    lastWakeAt: "2026-12-23T23:10:00-03:00", lastOutcome: "proposal_created",
    lastProposalStatus: "approved", pendingProposals: 2, nextWakeAt: null, now
  });
  assert.equal(rubiExpressionFromChain(queue, { unreadNotifications: 0, pendingProposals: 2 }), "aguardando");
  assert.equal(rubiExpressionFromChain(null, { unreadNotifications: 0, pendingProposals: 0 }), "observando");
  const agents = readFileSync("app/components/admin/agents-governance-view.tsx", "utf8");
  assert.match(agents, /motherDecisionBusy\s*\? "pensando"\s*: motherDecisionError\s*\? "erro"/);
});
