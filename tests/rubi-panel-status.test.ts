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
