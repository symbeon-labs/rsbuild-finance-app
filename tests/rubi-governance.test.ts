import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildGovernanceSummary } from "../lib/rubi-governance.js";

const base = {
  organizationId: "org-cliente",
  grants: [
    { organization_id: "org-cliente", status: "active", expires_at: "2027-03-19T00:00:00Z", daily_token_budget: 200000, capabilities: ["ler_acessos_auditoria"] },
    { organization_id: "org-outra", status: "active", expires_at: null, capabilities: ["generate_executive_memo"] },
    { organization_id: "org-cliente", status: "active", expires_at: "2020-01-01T00:00:00Z", capabilities: ["generate_executive_memo"] }
  ],
  proposals: [
    { status: "pending", requested_at: "2026-12-23T23:10:00Z" },
    { status: "approved", requested_at: "2026-12-23T20:00:00Z", title: "Revisar propostas pendentes", decided_at: "2026-12-23T23:15:00Z", decided_by_name: "JX" }
  ],
  audit: [
    { event_type: "rubi.workspace.escalation", occurred_at: "2026-12-24T08:00:00Z", metadata: {} },
    { event_type: "rubi.mother.wake", occurred_at: "2026-12-23T23:10:00Z", metadata: { origin: "cron", consultedIntelligences: true, executes: false } },
    { event_type: "integration.omie_titles_synced", occurred_at: "2026-12-24T08:28:00Z", metadata: { omieCalls: { calls: 12 } } }
  ],
  instances: { total: 1, workspaces: ["Cliente"], scope: "workspace" as const },
  now: new Date("2026-12-24T12:00:00Z")
};

test("cliente vê só o próprio workspace, sem provedor/modelo", () => {
  const items = buildGovernanceSummary({ ...base, isCentral: false });
  const text = JSON.stringify(items);
  assert.equal(items.find((i) => i.key === "concessoes")?.value, "ativo");
  assert.match(text, /Ler acessos e auditoria/);
  assert.doesNotMatch(text, /executive|groq|jev|openai|gpt|modelo/i);
  assert.equal(items.find((i) => i.key === "propostas")?.value, "1");
  // Cliente não vê bastidor: sem escalação, auditoria, consumo, instâncias.
  assert.equal(items.find((i) => i.key === "escalacoes"), undefined);
  assert.equal(items.find((i) => i.key === "consumo"), undefined);
  assert.equal(items.find((i) => i.key === "auditoria"), undefined);
  assert.doesNotMatch(text, /Escalações|Concessões/);
});

test("Rubi Central vê o conjunto de concessões", () => {
  const items = buildGovernanceSummary({
    ...base, isCentral: true,
    instances: { total: 2, workspaces: ["Cliente", "RSBUILD"], scope: "central" }
  });
  assert.equal(items.find((i) => i.key === "concessoes")?.value, "1 ativa");
  assert.match(JSON.stringify(items.find((i) => i.key === "gaps")), /sem validade definida/);
  assert.equal(items.find((i) => i.key === "instancias")?.value, "2");
  assert.equal(items.find((i) => i.key === "escalacoes")?.value, "1");
  assert.equal(items.find((i) => i.key === "consumo")?.value, "12 chamadas ao ERP");
});

test("sem registro, diz sem registro — nada inventado", () => {
  const items = buildGovernanceSummary({
    organizationId: "org", isCentral: false, grants: [], proposals: [], audit: [],
    instances: { total: 0, workspaces: [], scope: "workspace" }
  });
  assert.equal(items.find((i) => i.key === "despertar")?.value, "sem registro");
  assert.equal(items.find((i) => i.key === "concessoes")?.value, "em espera");
});

test("Central tem aba expansível de Governança ao lado da Transparência", () => {
  const hud = readFileSync("app/components/ai/rubi-transparency-hud.tsx", "utf8");
  assert.match(hud, /Governança · concessões e propostas/);
  assert.match(hud, /aria-expanded=\{govOpen\}/);
  assert.match(hud, /rubi-hud-stack/);
});

test("histórico de aprovações em destaque: quem, quando, o quê, aprovado≠executado", () => {
  for (const isCentral of [false, true]) {
    const items = buildGovernanceSummary({ ...base, isCentral });
    assert.equal(items[0].key, "aprovacoes");
    const text = JSON.stringify(items[0]);
    assert.match(text, /Revisar propostas pendentes/);
    assert.match(text, /por JX/);
    assert.match(text, /aprovado, ainda não executado/);
  }
});

test("caixinha oculta: só papel RSBUILD, cliente sem existência, acesso auditado", () => {
  const route = readFileSync("app/api/rubi/transparency/route.ts", "utf8");
  assert.match(route, /organizations\.slug", "rsbuild"/);
  assert.match(route, /rubi\.backstage\.viewed/);
  assert.match(route, /isPlatformAdmin && !isCentral \? \{ backstageAvailable: true \} : \{\}/);
  const hud = readFileSync("app/components/ai/rubi-transparency-hud.tsx", "utf8");
  assert.match(hud, /\{backstageAvailable && \(/);
});

test("histórico inclui aprovações humanas de conciliação, não só propostas", () => {
  const items = buildGovernanceSummary({
    ...base, isCentral: false,
    reconciliationApprovals: {
      totalItems: 2007,
      recent: [{ occurred_at: "2026-12-24T10:29:00Z", actor_name: "JX", label: "Agregados reconhecidos", items: 1520 }]
    }
  });
  assert.equal(items[0].value, "2008 registradas neste workspace");
  const text = JSON.stringify(items[0]);
  assert.match(text, /2007 decisão\(ões\) aprovada\(s\) por humanos/);
  assert.match(text, /Agregados reconhecidos \(1520 item\(ns\)\) — por JX/);
});

test("caixinha: dados reais do workspace e gaps da Decisão", () => {
  const items = buildGovernanceSummary({ ...base, isCentral: true, backstage: true, proposals: [], audit: [],
    realCounts: { pendingProposals: 0, auditTotal: 285, escalations: 0, syncs: 10, omieCalls: 0, lastWakeAt: null, centralWakeAt: "2026-12-24T15:13:00Z", centralPending: 2 } });
  assert.equal(items.find((i) => i.key === "concessoes")?.value, "1 ativa");
  assert.equal(items.find((i) => i.key === "auditoria")?.value, "285 registros neste workspace");
  const gaps = JSON.stringify(items.find((i) => i.key === "gaps"));
  assert.match(gaps, /sem Despertar/); assert.match(gaps, /Rubi Central/); assert.match(gaps, /consumo/);
});

test("Memória Viva visível e clicável; última verificação usa rotina real", () => {
  const items = buildGovernanceSummary({ ...base, isCentral: false, audit: [
    { event_type: "rubi.routine.check", occurred_at: "2026-12-24T16:10:00Z", metadata: {} }
  ], memory: { total: 2025, decisions: 2000, proposals: 3, observations: 22,
    recent: [{ occurred_at: "2026-12-24T13:29:00Z", label: "Decisão de conciliação registrada" }] },
    whatsapp: { locked: true, connected: false, piecesPresent: 0, piecesTotal: 4 } });
  assert.equal(items.find((i) => i.key === "memoria")?.value, "2025 registros neste workspace");
  assert.match(JSON.stringify(items.find((i) => i.key === "memoria")), /Decisão de conciliação registrada/);
  assert.notEqual(items.find((i) => i.key === "despertar")?.value, "sem registro");
  assert.match(items.find((i) => i.key === "whatsapp")?.value ?? "", /em desenvolvimento/);
  assert.doesNotMatch(JSON.stringify(items), /peças|bastidor/i);
});

test("caixinha: Despertar só na Central e gaps com próximo passo", () => {
  const items = buildGovernanceSummary({ ...base, isCentral: true, backstage: true, proposals: [], audit: [],
    realCounts: { pendingProposals: 0, auditTotal: 29324, escalations: 0, syncs: 10, omieCalls: 40, lastWakeAt: null, centralWakeAt: "2026-12-24T15:13:00Z", centralPending: 0 },
    memory: { total: 2025, decisions: 2000, proposals: 3, observations: 22, recent: [] },
    whatsapp: { locked: false, connected: false, piecesPresent: 0, piecesTotal: 4 } });
  assert.equal(items.find((i) => i.key === "despertar")?.value, "só na Central");
  const gaps = JSON.stringify(items.find((i) => i.key === "gaps"));
  assert.match(gaps, /Próximo passo/); assert.match(gaps, /Conectar Decisão/); assert.match(gaps, /WhatsApp/);
  assert.equal(items.find((i) => i.key === "consumo")?.value, "40 chamadas ao ERP");
});
