import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { resolveWorkspaceIdentity } from "../lib/workspace-identity";

test("identidade por workspace, QA herda a empresa", () => {
  assert.equal(resolveWorkspaceIdentity({ slug: "mundo_sabor" }).bannerUrl, "/brand-assets/mundo-sabor-banner.webp");
  assert.equal(resolveWorkspaceIdentity({ slug: "mundo_sabor_qa" }).brandColor, "#E56A2F");
  assert.equal(resolveWorkspaceIdentity({ slug: "mundo_sabor_qa" }).environmentBadge, "HOMOLOGAÇÃO · QA");
  assert.equal(resolveWorkspaceIdentity({ slug: "hub_acai" }).brandColor, "#7C3AED");
  assert.equal(resolveWorkspaceIdentity({ slug: "rsbuild" }).environmentBadge, "CENTRAL RSBUILD");
});

test("Nutrir+ só no QA: verde provisório e tagline, produção sem preset", () => {
  const qa = resolveWorkspaceIdentity({ slug: "nutrir_qa" });
  assert.equal(qa.brandColor, "#1F7A4D");
  assert.equal(qa.brandSoft, "#EAF5EE");
  assert.equal(qa.tagline, "Financeiro · Ciclo 1 — Homologação");
  assert.equal(qa.environmentBadge, "HOMOLOGAÇÃO · QA");
  // Casca de produção segurada não se apresenta como workspace vivo.
  const producao = resolveWorkspaceIdentity({ slug: "nutrir" });
  assert.equal(producao.brandColor, "#B5583C");
  assert.equal(producao.tagline, "Workspace operacional");
});

test("personalização salva vence o preset", () => {
  const identity = resolveWorkspaceIdentity({ slug: "mundo_sabor", logoUrl: "/custom.webp", brandColor: "#123456" });
  assert.equal(identity.bannerUrl, "/custom.webp");
  assert.equal(identity.brandColor, "#123456");
});

test("abrir workspace cai na Central e identidade fica no topo dela", () => {
  const hook = readFileSync("app/workspaces/operational/use-operational-workspace.ts", "utf8");
  assert.match(hook, /tab=workspace/);
  const home = readFileSync("app/components/executive/operational-workspace-home-view.tsx", "utf8");
  assert.match(home, /WorkspaceIdentityHeader/);
  assert.ok(home.indexOf("WorkspaceIdentityHeader") < home.indexOf("Buscar recurso"));
  const control = readFileSync("app/workspaces/control-tower-workspace.tsx", "utf8");
  assert.match(control, /WorkspaceIdentityHeader/);
});

test("Central abre com Gestão Bancária marcada, nunca Finanças por padrão", () => {
  const shared = readFileSync("app/workspaces/operational/shared.ts", "utf8");
  assert.match(shared, /section === "workspace"\) return "reconciliation"/);
  const hook = readFileSync("app/workspaces/operational/use-operational-workspace.ts", "utf8");
  assert.doesNotMatch(hook, /defaultModule\s*\n?\s*\?\? "finance"/);
  assert.match(hook, /nextModules\.reconciliation \? "reconciliation" : nextModules\.finance/);
});
