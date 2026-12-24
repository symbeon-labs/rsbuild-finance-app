import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { buildReasoningChain } from "../lib/rubi-reasoning-chain";
import { orbitDepth } from "../lib/rubi-orbit";

const now = new Date("2026-12-23T23:20:00.000Z");

test("cadeia honesta: despertar, proposta aprovada e fila real", () => {
  const chain = buildReasoningChain({
    lastWakeAt: "2026-12-23T23:10:43.000Z",
    lastOutcome: "proposal_created",
    lastProposalStatus: "approved",
    pendingProposals: 2,
    nextWakeAt: "2026-12-24T12:15:00.000Z",
    childrenOperating: 0,
    childrenTotal: 7,
    now
  });
  assert.deepEqual(chain.steps.map((s) => s.label), ["Fato", "Decisão", "Proposta", "Humano"]);
  assert.equal(chain.steps[2].detail, "aprovada · nada executado");
  assert.equal(chain.steps[3].state, "current");
  assert.match(chain.steps[3].detail, /2 propostas aguardando você/);
  assert.equal(chain.live, true);
  assert.match(chain.summary, /0\/7 Rubis de workspace operando/);
  assert.doesNotMatch(JSON.stringify(chain), /jev|groq|gpt-oss/i);
});

test("sem despertar a cadeia não finge pensamento", () => {
  const chain = buildReasoningChain({
    lastWakeAt: null,
    lastOutcome: null,
    lastProposalStatus: null,
    pendingProposals: 0,
    nextWakeAt: "2026-12-24T12:15:00.000Z",
    now
  });
  assert.equal(chain.live, false);
  assert.equal(chain.steps[0].state, "current");
  assert.equal(chain.steps[1].state, "waiting");
  assert.match(chain.summary, /sem despertar registrado/);
});

test("profundidade orbital: atrás menor/opaco, frente maior/sólido", () => {
  const back = orbitDepth({ y: -168 }, 168);
  const front = orbitDepth({ y: 168 }, 168);
  assert.ok(back.scale < front.scale);
  assert.ok(back.opacity < front.opacity);
  assert.equal(back.behind, true);
  assert.ok(back.zIndex < 3 && front.zIndex > 3);
});

test("Central RSBUILD lê a mãe da fonte única e renderiza cadeia/orbita/cristal", () => {
  const tower = readFileSync("app/workspaces/control-tower-workspace.tsx", "utf8");
  assert.match(tower, /fetch\("\/api\/agents"/);
  assert.match(tower, /buildReasoningChain/);
  assert.match(tower, /reasoningChain=\{motherChain\}/);
  assert.match(tower, /honestMotion/);
  const center = readFileSync("app/components/ai/rubi-command-center.tsx", "utf8");
  assert.match(center, /rubi-reasoning-chain/);
  assert.match(center, /orbitDepth\(point, ry\)/);
  const presence = readFileSync("app/components/ai/rubi-presence.tsx", "utf8");
  assert.doesNotMatch(presence, /rubi-crystal|<polygon/);
  assert.match(presence, /rubi-floor-shadow/);
  assert.match(presence, /RubiSprite/);
  const css = readFileSync("app/components/ai/assistant-motion.css", "utf8");
  assert.match(css, /rotateX\(56deg\)/);
  assert.match(css, /\.rubi-chain-packet/);
  assert.match(css, /\.rubi-chain-packet \{ animation: none !important; display: none; \}/);
  assert.match(css, /@media \(max-width: 760px\) \{\n  \.rubi-reasoning-chain/);
  // ambiente do núcleo ativo reutiliza a cor atual, crossfade só opacity
  assert.match(center, /--active-node-color/);
  assert.match(css, /\.rubi-ambient \{[^}]*transition: opacity/);
  assert.match(css, /has-active-node \.rubi-ambient \{ opacity: 1; \}/);
});
