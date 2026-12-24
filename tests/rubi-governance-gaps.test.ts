import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { assessAgentGrant } from "../lib/agent-grant-policy.js";
import { auditActorLabel, auditDetailSummary } from "../lib/audit-presentation.js";
import { buildGovernanceSummary } from "../lib/rubi-governance.js";

const now = new Date("2026-12-24T12:00:00Z");

test("concessão sem validade ou teto fica em espera, não operacional", () => {
  assert.equal(assessAgentGrant({ status: "active", expires_at: null, daily_token_budget: null }, now).operational, false);
  assert.deepEqual(
    assessAgentGrant({ status: "active", expires_at: null, daily_token_budget: null }, now).issues,
    ["missing_expiry", "missing_daily_budget"]
  );
  assert.equal(assessAgentGrant({
    status: "active", expires_at: "2027-03-19T00:00:00Z", daily_token_budget: 200000,
  }, now).operational, true);
});

test("DPO configurado aparece; ausente é declarado com caminho de cadastro", () => {
  const base = {
    organizationId: "org", isCentral: false, grants: [], proposals: [], audit: [],
    instances: { total: 0, workspaces: [], scope: "workspace" as const }, now,
  };
  const configured = buildGovernanceSummary({
    ...base,
    privacy: { available: true, controllerName: "Empresa", dpoName: "Ana", dpoEmail: "dpo@empresa.com.br" },
  });
  assert.match(JSON.stringify(configured.find((i) => i.key === "privacidade")), /Ana · dpo@empresa\.com\.br/);
  const missing = buildGovernanceSummary({
    ...base,
    privacy: { available: true, controllerName: null, dpoName: null, dpoEmail: null },
  });
  assert.equal(missing.find((i) => i.key === "privacidade")?.value, "DPO a configurar");
  assert.match(JSON.stringify(missing.find((i) => i.key === "privacidade")), /Agentes · Privacidade e LGPD/);
});

test("auditoria nomeia ator/processo e detalhe sem travessão mudo", () => {
  assert.equal(auditActorLabel({ actorKind: "agent", agentName: "Rubi" }), "Rubi · agente");
  assert.equal(auditActorLabel({ actorKind: "system" }), "Sistema · rotina automática");
  assert.match(auditActorLabel({}), /Ator não registrado/);
  assert.match(
    auditDetailSummary("rubi.routine.check", { pendingMovements: 2062, executes: false }),
    /2062 movimentos pendentes/
  );
  const view = readFileSync("app/components/admin/audit-trail-view.tsx", "utf8");
  assert.match(view, /Ocultar verificações de rotina/);
  assert.match(view, /Escopo: só/);
});

test("regularização e DPO têm caminho auditado na interface", () => {
  const route = readFileSync("app/api/agent-grants/route.ts", "utf8");
  assert.match(route, /agent\.grant\.limits_regularized/);
  assert.match(route, /is_platform_administrator/);
  const panel = readFileSync("app/components/admin/lgpd-privacy-panel.tsx", "utf8");
  assert.match(panel, /Privacidade e LGPD/);
  assert.match(panel, /\/api\/lgpd/);
  const audit = readFileSync("lib/api/audit.ts", "utf8");
  assert.match(audit, /actor_kind/);
  assert.doesNotMatch(readFileSync("app/api/rubi/transparency/route.ts", "utf8"), /actor_kind: "human"/);
});
