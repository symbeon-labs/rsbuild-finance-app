import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { RUBI_PARTICLE_MAX, particleFlow, particlePoint } from "../lib/rubi-particle-flow";

test("repouso: fluxo sutil nos dois sentidos, presença sem fingir execução", () => {
  const flow = particleFlow({});
  assert.ok(flow.outbound.count >= 1 && flow.inbound.count >= 1);
  assert.ok(flow.outbound.opacity <= 0.25 && flow.inbound.opacity <= 0.25);
  assert.ok(flow.outbound.periodMs >= 8000 && flow.inbound.periodMs >= 8000);
});

test("pendência real: módulo reporta mais forte para a Rubi", () => {
  const rest = particleFlow({});
  const pending = particleFlow({ badge: 2062 });
  assert.ok(pending.inbound.count > rest.inbound.count);
  assert.ok(pending.inbound.opacity > pending.outbound.opacity);
  assert.ok(pending.inbound.periodMs < rest.inbound.periodMs);
});

test("foco e raciocínio real acendem; rajada só com evento recente", () => {
  assert.ok(particleFlow({ active: true }).outbound.opacity >= 0.9);
  assert.ok(particleFlow({ reasoning: true }).outbound.periodMs <= 2000);
  const burst = particleFlow({ burstAgeMs: 100 });
  assert.equal(burst.outbound.count, RUBI_PARTICLE_MAX);
  assert.equal(burst.inbound.count, RUBI_PARTICLE_MAX);
  assert.ok(particleFlow({ burstAgeMs: 60_000 }).outbound.count < RUBI_PARTICLE_MAX);
  assert.ok(particleFlow({ recentEventAgeMs: 5_000 }).inbound.opacity > particleFlow({}).inbound.opacity);
});

test("reduced-motion reduz sem matar o fluxo", () => {
  const flow = particleFlow({ badge: 50, active: true, reducedMotion: true });
  assert.ok(flow.outbound.count >= 1 && flow.inbound.count >= 1);
  assert.ok(flow.outbound.count <= 3);
  assert.ok(flow.outbound.periodMs > particleFlow({ active: true }).outbound.periodMs);
});

test("partícula viaja nos dois sentidos em pistas separadas", () => {
  const node = { x: 200, y: 0 };
  assert.deepEqual(particlePoint(node, 0, "outbound"), { x: 0, y: 0 });
  assert.deepEqual(particlePoint(node, 1, "outbound"), { x: 200, y: 0 });
  assert.deepEqual(particlePoint(node, 0, "inbound"), { x: 200, y: 0 });
  assert.deepEqual(particlePoint(node, 1, "inbound"), { x: 0, y: 0 });
  const out = particlePoint(node, 0.5, "outbound");
  const inn = particlePoint(node, 0.5, "inbound");
  assert.equal(out.x, inn.x);
  assert.ok(out.y > 0 && inn.y < 0, "pistas opostas não se sobrepõem");
});

test("Central liga partículas ao estado real e mantém a Rubi original", () => {
  const center = readFileSync("app/components/ai/rubi-command-center.tsx", "utf8");
  assert.match(center, /particleFlow\(\{/);
  assert.match(center, /badge: mod\.badge/);
  assert.match(center, /recentEventAgeMs/);
  assert.match(center, /burstAgeMs/);
  assert.match(center, /is-\$\{direction\}/);
  assert.match(center, /RubiPresence/);
  const css = readFileSync("app/components/ai/assistant-motion.css", "utf8");
  assert.match(css, /\.rubi-particle\.is-inbound \{/);
  assert.match(css, /\.rubi-neural, \.rubi-hud-rings \{ display: none; \}/);
});

test("Painel do dia fica abaixo da Central como mostradores de transparência", () => {
  const home = readFileSync("app/components/executive/operational-workspace-home-view.tsx", "utf8");
  const central = home.indexOf("<RubiCommandCenter");
  const panel = home.indexOf("O que ela está vendo agora");
  const shortcuts = home.indexOf('aria-label={resourceQuery ? "Resultados da busca" : "Atalhos"}');
  assert.ok(central >= 0 && panel > central && panel < shortcuts, "painel logo abaixo da Central, antes dos atalhos");
  assert.match(home, /PAINEL DO DIA · TRANSPARÊNCIA DA RUBI/);
  assert.match(home, /Mesmos números da mesa e do registro/);
  for (const source of ["motor da mesa de conciliação", "extratos importados no registro", "registro permanente de títulos"]) {
    assert.ok(home.includes(source), source);
  }
  assert.match(home, /lido às/);
  // clicável até a camada/módulo de cada número
  assert.match(home, /onClick=\{\(\) => onNavigateToSection\("conciliacao"\)\}/);
  assert.match(home, /onClick=\{\(\) => onNavigateToSection\("baixas"\)\}/);
  const hook = readFileSync("app/workspaces/operational/use-operational-workspace.ts", "utf8");
  assert.match(hook, /observedAt: new Date\(\)\.toISOString\(\)/);
  assert.match(hook, /Mesmo motor da mesa/);
});

test("observação da Torre: áreas reportam mais do que ela orienta", async () => {
  const { particleFlow } = await import("../lib/rubi-particle-flow");
  const flow = particleFlow({ observation: true });
  assert.ok(flow.inbound.count > flow.outbound.count);
  assert.ok(flow.inbound.opacity > flow.outbound.opacity);
  const rest = particleFlow({});
  assert.ok(flow.inbound.count > rest.inbound.count);
});

test("olhos na proporção contida e teto de partículas leve", () => {
  const sprite = readFileSync("app/components/ai/pet-sprite.tsx", "utf8");
  assert.match(sprite, /width="6\.8" height="11\.2"/);
  assert.doesNotMatch(sprite, /width="8\.2" height="13\.6"/);
  assert.ok(RUBI_PARTICLE_MAX <= 4);
  const css = readFileSync("app/components/ai/assistant-motion.css", "utf8");
  assert.match(css, /\.is-hovered \.rs-rubi-eye-scale \{ transform: scale\(1\.04\); \}/);
  assert.match(css, /\.rubi-presence\.is-paused \*/);
  const center = readFileSync("app/components/ai/rubi-command-center.tsx", "utf8");
  assert.match(center, /stageRect/);
  assert.match(center, /now - lastPaint < 32/);
});
