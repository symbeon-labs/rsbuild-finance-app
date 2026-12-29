import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
const view = readFileSync("app/components/executive/operational-workspace-home-view.tsx", "utf8");
const css = readFileSync("app/fluidez.css", "utf8");
test("busca acima dos atalhos, sem Central da Rubi na home do cliente", () => {
  assert.ok(view.indexOf("Buscar recurso") < view.indexOf("{shortcutsSection}"));
  assert.doesNotMatch(view, /RubiCommandCenter/);
});
test("atalhos no começo nos dois ambientes, antes do Painel do dia", () => {
  assert.ok(view.indexOf("{shortcutsSection}") < view.indexOf("PAINEL DO DIA"));
  assert.ok(view.includes("minHeight: 124"));
});
test("Central de Comandos fora da home do cliente, QA e operacional iguais", () => {
  assert.doesNotMatch(view, /RubiCommandCenter|showRubiCommandCenter|isQaEnvironment/);
  assert.match(view, /aria-label="Rubi, próxima ação"/);
});
test("título da busca maior, convidativo e centralizado acima da barra", () => {
  assert.ok(view.includes('clamp(24px, 3.4vw, 32px)'));
  assert.ok(view.indexOf("O que você procura?") < view.indexOf('type="search"'));
  assert.ok(view.includes('justifyItems: "center", textAlign: "center"'));
});
test("painel compacto mantendo órbita", () => {
  assert.ok(css.includes(".rubi-orbit-stage { height: 510px; }")); // mínima sem cortar núcleo do topo
});
test("apresentação do cliente: Início nos dois ambientes, sem botão Central", () => {
  const workspace = readFileSync("app/workspaces/operational-workspace.tsx", "utf8");
  const sidebar = readFileSync("app/components/shell/sidebar.tsx", "utf8");
  const topbar = readFileSync("app/components/shell/topbar.tsx", "utf8");
  assert.match(workspace, /homeLabel="Início"/);
  assert.match(workspace, /onBackToControl=\{holdingOrganizationId && organizationSlug\.endsWith\("_qa"\)/);
  assert.match(sidebar, /const homeLabel = isRsbuildWorkspace \? "Central" : "Início";/);
  assert.match(topbar, /section === "workspace" \? homeLabel/);
  assert.match(view, /"PAINEL DO DIA"/);
  assert.match(view, /"Operação agora"/);
});
test("contadores legíveis: hint de atenção e badge da Torre com contraste", () => {
  const torre = readFileSync("lib/torre-rubi.ts", "utf8");
  const globals = readFileSync("app/globals.css", "utf8");
  const mesa = readFileSync("app/components/finance/conciliacao-view.tsx", "utf8");
  assert.match(view, /Movimentos elegíveis sem sugestão — agregados ficam na trilha própria/);
  assert.match(torre, /Movimentos elegíveis sem sugestão — agregados ficam na trilha própria/);
  assert.doesNotMatch(globals, /\.torre-command-tab--active \.torre-command-badge \{\s*background: rgba\(255, 255, 255, 0\.2\);\s*color: #FFFFFF;/);
  assert.match(mesa, /pares sugeridos/);
});
