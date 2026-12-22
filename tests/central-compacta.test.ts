import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const view = readFileSync("app/components/executive/operational-workspace-home-view.tsx", "utf8");
const css = readFileSync("app/fluidez.css", "utf8");
test("busca acima do painel da Rubi", () => {
  assert.ok(view.indexOf("Buscar recurso") < view.indexOf("<RubiCommandCenter"));
});
test("atalhos em lista curta, sem quadrados", () => {
  assert.ok(!view.includes('aspectRatio: "1 / 1"'));
  assert.ok(view.includes("minHeight: 56"));
});
test("painel compacto mantendo órbita", () => {
  assert.ok(css.includes(".rubi-orbit-stage { height: 462px; }")); // mínima sem cortar núcleo do topo
});
