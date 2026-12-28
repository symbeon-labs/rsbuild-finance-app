import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { searchPlatformResources } from "../lib/resource-search.js";

const all = { finance: true, reconciliation: true, logistics: true, audit: true };

test("operacional sem Torre orbital: seção abre atalhos sóbrios; QA mantém a Torre", () => {
  const workspace = readFileSync("app/workspaces/operational-workspace.tsx", "utf8");
  assert.match(
    workspace,
    /section === "torre-controle" && !organizationSlug\.endsWith\("_qa"\)[\s\S]*?<OperationalShortcutsView/
  );
  assert.match(
    workspace,
    /section === "torre-controle" && organizationSlug\.endsWith\("_qa"\)[\s\S]*?<TorreControleView/
  );
  assert.match(workspace, /torreLabel=\{organizationSlug\.endsWith\("_qa"\) \? undefined : "Atalhos"\}/);
});

test("atalhos sóbrios em ordem de processo, com números reais e sem palco orbital", () => {
  const view = readFileSync("app/components/executive/operational-shortcuts-view.tsx", "utf8");
  assert.ok(view.indexOf('title: "Entradas"') < view.indexOf('title: "Conciliar"'));
  assert.ok(view.indexOf('title: "Conciliar"') < view.indexOf('title: "Fechamento"'));
  assert.match(view, /pendentes na conciliação/);
  assert.match(view, /pedem revisão/);
  assert.match(view, /títulos em aberto/);
  assert.doesNotMatch(view, /RubiCommandCenter|torre-brain|CÉREBRO DA OPERAÇÃO|rubi-orbit/);
});

test("sidebar e topo dizem Atalhos no operacional; QA/RSBUILD intactos", () => {
  const sidebar = readFileSync("app/components/shell/sidebar.tsx", "utf8");
  const topbar = readFileSync("app/components/shell/topbar.tsx", "utf8");
  assert.match(sidebar, /const operationalShortcuts = !isRsbuildWorkspace && !currentOrgId\.endsWith\("_qa"\);/);
  assert.match(sidebar, /operationalShortcuts && item\.id === "torre-controle" \? "Atalhos" : item\.label/);
  assert.match(topbar, /section === "torre-controle" && torreLabel \? torreLabel/);
});

test("busca do Início: operacional encontra Atalhos operacionais; QA mantém Torre de controle", () => {
  const operational = searchPlatformResources("torre de controle", all, 8, { operational: true });
  assert.equal(operational[0]?.title, "Atalhos operacionais");
  assert.equal(operational[0]?.section, "torre-controle");
  const qa = searchPlatformResources("torre de controle", all, 8);
  assert.equal(qa[0]?.title, "Torre de controle");
  const home = readFileSync("app/components/executive/operational-workspace-home-view.tsx", "utf8");
  assert.match(home, /searchPlatformResources\(resourceQuery, enabledModules, 8, \{ operational: operationalLayout \}\)/);
});
