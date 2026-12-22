import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { rubiCentralState, rubiPanelAttention, rubiPanelLine } from "../lib/rubi-panel-status";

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
