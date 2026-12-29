import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { searchPlatformResources } from "../lib/resource-search.js";

const all = { finance: true, reconciliation: true, logistics: true, audit: true };

// Correção de escopo de JX (2026-12-29 17:20): o atalho era só para a
// Central da Rubi; a Torre de Controle continua no operacional e no QA,
// só sem animação. Governança não recebe bloco de atalhos.
test("Torre presente no operacional e no QA, sem atalhos em Governança", () => {
  const workspace = readFileSync("app/workspaces/operational-workspace.tsx", "utf8");
  assert.match(workspace, /section === "torre-controle" && \([\s\S]*?<TorreControleView/);
  assert.doesNotMatch(workspace, /OperationalShortcutsView/);
  assert.doesNotMatch(workspace, /torreLabel/);
  assert.match(workspace, /homeLabel="Início"/);
});

test("home do cliente: atalhos no lugar da Central da Rubi, QA e operacional iguais", () => {
  const home = readFileSync("app/components/executive/operational-workspace-home-view.tsx", "utf8");
  assert.doesNotMatch(home, /RubiCommandCenter|CENTRAL DE COMANDOS|rubi-orbit/);
  assert.match(home, /\{shortcutsSection\}/);
  assert.match(home, /aria-label="Rubi, próxima ação"/);
});

test("Torre sem animação: nada orbital, registros estáticos, abas simples e Juros por mês", () => {
  const rubi = readFileSync("app/components/executive/torre-controle/rubi-torre.tsx", "utf8");
  assert.doesNotMatch(rubi, /RubiCommandCenter|RubiOrbitModule|animationDelay|CÉREBRO DA OPERAÇÃO|se organizando/);
  assert.match(rubi, /Últimos registros reais/);
  assert.match(rubi, /VISÃO DA DIRETORIA/);
  const view = readFileSync("app/components/executive/torre-controle-view.tsx", "utf8");
  for (const label of ["Operação", "Caixa 7–60d", "Controladoria", "Documentos e Omie", "Resultado"]) {
    assert.ok(view.includes(label), label);
  }
  assert.match(view, /MonthlyInterestPanel/);
  const estrategia = readFileSync("app/components/executive/torre-controle/tab-estrategia.tsx", "utf8");
  assert.match(estrategia, /Ação imediata/);
  const header = readFileSync("app/components/executive/torre-controle/header.tsx", "utf8");
  assert.match(header, /torreProcessNav/);
});

test("sidebar, topo e busca nomeiam Torre de controle nos dois ambientes; home é Início", () => {
  const sidebar = readFileSync("app/components/shell/sidebar.tsx", "utf8");
  assert.doesNotMatch(sidebar, /operationalShortcuts/);
  assert.match(sidebar, /const homeLabel = isRsbuildWorkspace \? "Central" : "Início";/);
  const topbar = readFileSync("app/components/shell/topbar.tsx", "utf8");
  assert.doesNotMatch(topbar, /torreLabel/);
  for (const operational of [true, false]) {
    const found = searchPlatformResources("torre de controle", all, 8, { operational });
    assert.equal(found[0]?.title, "Torre de controle");
    assert.equal(found[0]?.section, "torre-controle");
  }
});
