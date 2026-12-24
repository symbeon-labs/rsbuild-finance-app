import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = process.cwd();
const sound = readFileSync(join(root, "lib/rubi-sound.ts"), "utf8");
const center = readFileSync(join(root, "app/components/ai/rubi-command-center.tsx"), "utf8");
const css = readFileSync(join(root, "app/components/ai/assistant-motion.css"), "utf8");

test("som sintetizado, baixo, só após gesto, desligável com preferência salva", () => {
  assert.match(sound, /AudioContext/);
  assert.match(sound, /gestured/);
  assert.match(sound, /0\.035/);
  assert.match(sound, /localStorage/);
  assert.match(center, /playNodeTone\(i, soundRef\.current\)/);
  assert.match(center, /onPointerDown=\{unlockRubiSound\}/);
  assert.match(center, /Desligar sons da Central/);
  assert.match(center, /writeRubiSound\(!soundOn\)/);
});

test("aro girável com inércia, núcleos clicáveis, swipe no celular", () => {
  assert.match(center, /onStagePointerDown/);
  assert.match(center, /closest\("button, input, a"\)/);
  assert.match(center, /drag\.velocity/);
  assert.match(center, /Inércia suave do arrasto/);
  assert.match(center, /swipe gira a seleção/);
  assert.match(center, /prefers-reduced-motion: reduce/);
  assert.match(css, /\.rubi-orbit-stage \{ cursor: grab; touch-action: pan-y; \}/);
});
