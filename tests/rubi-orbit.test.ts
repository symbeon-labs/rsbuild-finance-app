import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { orbitPoint, pulsePoint } from "../lib/rubi-orbit";

test("nós distribuem em elipse ao redor do centro e orbitam com o ângulo", () => {
  const top = orbitPoint(0, 6, 0, 292, 196);
  assert.ok(Math.abs(top.x) < 0.001 && top.y === -196);
  const moved = orbitPoint(0, 6, 60, 292, 196);
  const next = orbitPoint(1, 6, 0, 292, 196);
  assert.ok(Math.abs(moved.x - next.x) < 0.001 && Math.abs(moved.y - next.y) < 0.001);
});

test("pulso viaja do centro ao nó sem passar do alvo", () => {
  assert.deepEqual(pulsePoint({ x: 100, y: -50 }, 0), { x: 0, y: 0 });
  assert.deepEqual(pulsePoint({ x: 100, y: -50 }, 0.5), { x: 50, y: -25 });
  assert.deepEqual(pulsePoint({ x: 100, y: -50 }, 2), { x: 100, y: -50 });
});

test("órbita pausa no foco, celular estático e reduced-motion parado", () => {
  const source = readFileSync("app/components/ai/rubi-command-center.tsx", "utf8");
  assert.match(source, /activeRef\.current !== null \? 0/);
  assert.match(source, /prefers-reduced-motion: reduce/);
  assert.match(source, /window\.innerWidth <= 760/);
  const css = readFileSync("app/components/ai/assistant-motion.css", "utf8");
  assert.match(css, /\.rubi-orbit-node \{ position: static; transform: none !important; \}/);
  assert.match(css, /\.rubi-neural-pulse \{ display: none; \}/);
});

test("núcleos têm cor própria, hover acende e órbita gira sem interação", () => {
  const source = readFileSync("app/components/ai/rubi-command-center.tsx", "utf8");
  // identidade cromática por módulo, nas duas Centrais sem repetir cor na chamada
  for (const label of ["Documentos", "Conciliar", "Finanças", "Precificação", "Governança", "Empresas", "Notificações"]) {
    assert.match(source, new RegExp(`"?${label}"?: "#[0-9a-f]{6}"`));
  }
  assert.match(source, /"--node-color": moduleColor\(mod\)/);
  assert.match(source, /fill=\{moduleColor\(mod\)\}/);
  // sem interação gira; hover desacelera; ativo pausa, com velocidade suavizada
  assert.match(source, /hoverRef\.current \? 1\.2 : 6/);
  assert.match(source, /speed \+= \(target - speed\)/);
  const css = readFileSync("app/components/ai/assistant-motion.css", "utf8");
  assert.match(css, /\.rubi-node-btn:hover \.rubi-node-core[^{]*\{[^}]*var\(--node-color/);
  assert.match(css, /\.rubi-neural-line\.is-active \{ stroke: var\(--node-color/);
  assert.match(css, /has-active-node \.rubi-node-btn:not\(\.is-active\)/);
});
