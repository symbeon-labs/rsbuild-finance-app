import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const states = ["idle","happy","confident","thinking","analyzing","writing","surprised","attention","uncertain","understanding","executing","warning","error","offline","sleeping","listening","speaking","processing"];

test("all 18 pet states have six-frame SVG spritesheets", () => {
  for (const state of states) {
    const file = join(process.cwd(), "public", "pet", state + ".svg");
    assert.ok(existsSync(file), "missing " + state);
    const svg = readFileSync(file, "utf8");
    assert.match(svg, /width="576" height="96"/);
    const frameOffsets = new Set(Array.from(svg.matchAll(/<g transform="translate\\((\\d+),0\\)">/g), match => match[1]));
    assert.equal(frameOffsets.size, 6, state + " must have six frames");
  }
});

test("PetSprite uses six-step CSS sprite animation", () => {
  const component = readFileSync(join(process.cwd(), "app/components/ai/pet-sprite.tsx"), "utf8");
  assert.match(component, /backgroundSize: "600% 100%"/);
  assert.match(component, /steps\\(6, end\\)/);
});
