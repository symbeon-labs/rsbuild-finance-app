import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const view = readFileSync("app/components/executive/operational-workspace-home-view.tsx", "utf8");
const css = readFileSync("app/fluidez.css", "utf8");
test("busca acima do painel da Rubi", () => {
  assert.ok(view.indexOf("Buscar recurso") < view.indexOf("<RubiCommandCenter"));
});
test("atalhos no começo no operacional; QA mantém atalhos embaixo", () => {
  assert.ok(view.indexOf("{operationalLayout && shortcutsSection}") < view.indexOf("<RubiCommandCenter"));
  assert.ok(view.indexOf("{operationalLayout && shortcutsSection}") < view.indexOf("PAINEL DO DIA"));
  assert.ok(view.indexOf("{!operationalLayout && shortcutsSection}") > view.indexOf("PAINEL DO DIA"));
  assert.ok(view.includes("minHeight: 124"));
});
test("Central de Comandos não aparece no operacional; QA mantém como está", () => {
  assert.match(view, /const isQaEnvironment = organizationSlug\.endsWith\("_qa"\);/);
  assert.match(view, /const operationalLayout = !isQaEnvironment;/);
  assert.match(view, /const showRubiCommandCenter = !operationalLayout;/);
  assert.ok(view.indexOf("{showRubiCommandCenter && (") < view.indexOf("<RubiCommandCenter"));
});
test("título da busca maior, convidativo e centralizado acima da barra", () => {
  assert.ok(view.includes('clamp(24px, 3.4vw, 32px)'));
  assert.ok(view.indexOf("O que você procura?") < view.indexOf('type="search"'));
  assert.ok(view.includes('justifyItems: "center", textAlign: "center"'));
});
test("painel compacto mantendo órbita", () => {
  assert.ok(css.includes(".rubi-orbit-stage { height: 510px; }")); // mínima sem cortar núcleo do topo
});
