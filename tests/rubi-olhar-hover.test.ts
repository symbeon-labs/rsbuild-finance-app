import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = process.cwd();
const hook = readFileSync(join(root, "app/components/ai/use-rubi-gaze.ts"), "utf8");
const presence = readFileSync(join(root, "app/components/ai/rubi-presence.tsx"), "utf8");
const sprite = readFileSync(join(root, "app/components/ai/pet-sprite.tsx"), "utf8");
const css = readFileSync(join(root, "app/components/ai/assistant-motion.css"), "utf8");

test("olhar acompanha mouse e toque, suave e com limite, sem re-render", () => {
  assert.match(hook, /pointermove/);
  assert.match(hook, /pointerdown/);
  assert.match(hook, /requestAnimationFrame/);
  assert.match(hook, /Math\.max\(-1, Math\.min\(1,/);
  assert.match(hook, /--rubi-gx/);
  assert.match(hook, /is-tracking/);
  assert.doesNotMatch(hook, /useState/);
});

test("hover/toque sobre ela gera reação; reduced-motion contido, pausa fora de tela", () => {
  assert.match(hook, /pointerenter/);
  assert.match(hook, /is-hovered/);
  assert.match(hook, /prefers-reduced-motion: reduce/);
  assert.match(hook, /reduced \? 0\.4 : 1/);
  assert.match(hook, /IntersectionObserver/);
  assert.match(hook, /document\.hidden/);
  assert.match(css, /\.is-tracking \.rs-rubi-eye-gaze \{[^}]*transform: translate\(var\(--rubi-gx/);
  assert.match(css, /\.is-hovered \.rs-rubi-eye-scale \{ transform: scale\(1\.04\)/);
  assert.match(css, /\.is-hovered \.rs-rubi-halo-hot \{ opacity: 0\.95/);
});

test("mesma Rubi original na Central e no botão, sem rosto novo", () => {
  assert.match(presence, /useRubiGaze<HTMLDivElement>/);
  assert.match(sprite, /useRubiGaze<HTMLButtonElement>/);
  assert.match(presence, /RubiSprite/);
  assert.doesNotMatch(sprite, /mouth|boca|sobrancelha|eyebrow/i);
});
