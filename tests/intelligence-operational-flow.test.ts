import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  accessModeForIntelligenceEnvironment,
  canConfigureIntelligenceConnection,
  isIntelligenceEnvironmentCompatible,
  organizationIntelligenceEnvironment
} from "../lib/intelligence-assignment-policy";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");

test("inteligência operacional: ambiente vem da organização e production força contratual", () => {
  const operational = { slug: "mundo_sabor", execution_environment: "production" };
  const qa = { slug: "mundo_sabor_qa", execution_environment: "qa" };
  const sandbox = { slug: "rsbuild_qa_alpha", execution_environment: "sandbox" };

  assert.equal(organizationIntelligenceEnvironment(operational), "production");
  assert.equal(organizationIntelligenceEnvironment(qa), "qa");
  assert.equal(organizationIntelligenceEnvironment(sandbox), "sandbox");
  assert.equal(organizationIntelligenceEnvironment({ slug: "hub_acai_qa" }), "qa");
  assert.equal(organizationIntelligenceEnvironment({ slug: "hub_acai" }), "production");

  assert.equal(isIntelligenceEnvironmentCompatible(operational, "production"), true);
  assert.equal(isIntelligenceEnvironmentCompatible(operational, "qa"), false);
  assert.equal(isIntelligenceEnvironmentCompatible(qa, "production"), false);
  assert.equal(isIntelligenceEnvironmentCompatible(qa, "sandbox"), true);
  assert.equal(isIntelligenceEnvironmentCompatible(sandbox, "qa"), true);

  assert.equal(accessModeForIntelligenceEnvironment("internal", "production"), "contractual");
  assert.equal(accessModeForIntelligenceEnvironment("beta", "production"), "contractual");
  assert.equal(accessModeForIntelligenceEnvironment("beta", "qa"), "beta");
});

test("inteligência operacional: conexão exige QA/Sandbox ou production contratual", () => {
  assert.equal(canConfigureIntelligenceConnection(null), false);
  assert.equal(canConfigureIntelligenceConnection({ access_mode: "internal", environments: ["qa"] }), true);
  assert.equal(canConfigureIntelligenceConnection({ access_mode: "beta", environments: ["sandbox"] }), true);
  assert.equal(canConfigureIntelligenceConnection({ access_mode: "contractual", environments: ["production"] }), true);
  assert.equal(canConfigureIntelligenceConnection({ access_mode: "internal", environments: ["production"] }), false);
  assert.equal(canConfigureIntelligenceConnection({ access_mode: "beta", environments: ["production"] }), false);
});

test("inteligência operacional: painel lista operacional/QA e não filtra só QA", () => {
  const panel = read("app/components/admin/intelligence-governance-panel.tsx");
  assert.match(panel, /execution_environment\?:string\|null/);
  assert.match(panel, /organizationIntelligenceEnvironment/);
  assert.match(panel, /canConfigureIntelligenceConnection\(activeAssignment\)/);
  assert.match(panel, /\["production","qa","sandbox"\]/);
  assert.match(panel, /Operacional exige modalidade contratual/);
  assert.match(panel, /organizationLabel\(o\)/);
  assert.match(panel, /organization\.slug==="rsbuild"[\s\S]*Rubi Central \/ governança/);
  assert.match(panel, /Number\(b\.slug==="rsbuild"\)-Number\(a\.slug==="rsbuild"\)/);
  assert.doesNotMatch(panel, /\.filter\(\(o:Organization\)=>o\.slug\.endsWith\("_qa"\)/);
  assert.doesNotMatch(panel, /environments\.some\(e=>e==="qa"\|\|e==="sandbox"\)/);
});

test("inteligência operacional: catálogo começa pelo JEV e depois LLM Groq selecionável", () => {
  const catalog = read("app/components/admin/controlled-agent-integrations-panel.tsx");
  assert.match(catalog, /\["jev","JEV \/ TypeSafe"\],\["groq","Groq"\]/);
  assert.match(catalog, /jev:\{model:"jev-1\.14\.0",sourceUri:"https:\/\/api\.typesafe\.ai\/v1\/systemone",runtime:"decision-engine"\}/);
  assert.match(catalog, /groq:\{model:"openai\/gpt-oss-120b",sourceUri:"https:\/\/api\.groq\.com\/openai\/v1",runtime:"api"\}/);
  assert.match(catalog, /chooseProvider\("jev"\)/);
  assert.match(catalog, /chooseProvider\("groq"\)/);
  assert.match(catalog, /Comece pelo JEV/);
  assert.match(catalog, /Depois do JEV, cadastre o LLM selecionado/);
});

test("inteligência operacional: rotas aceitam jev/groq e expõem ambiente da organização", () => {
  const assignments = read("app/api/intelligence-assignments/route.ts");
  const registry = read("app/api/intelligence-registry/route.ts");
  const connections = read("app/api/intelligence-connections/route.ts");
  const agentIntegrations = read("app/api/agent-integrations/route.ts");

  assert.match(assignments, /select\("id,slug,display_name,execution_environment"\)/);
  assert.match(assignments, /production_organization_required/);
  assert.match(assignments, /environment_organization_mismatch/);
  assert.match(registry, /"jev", "groq"/);
  assert.match(connections, /"jev","groq"/);
  assert.match(connections, /connection_provider_mismatch/);
  assert.match(agentIntegrations, /"jev", "groq"/);
});

test("inteligência operacional: migration valida organização×ambiente e provedores", () => {
  const migration = read("supabase/migrations/20261231000000_intelligence_operational_flow.sql");

  assert.match(migration, /intelligence_registry_provider_check[\s\S]*'jev','groq'/);
  assert.match(migration, /intelligence_connections_provider_check[\s\S]*'jev','groq'/);
  assert.match(migration, /agent_integrations_provider_check[\s\S]*'jev','groq'/);
  assert.match(migration, /environment_organization_mismatch/);
  assert.match(migration, /production_organization_required/);
  assert.match(migration, /qa_organization_required/);
  assert.match(migration, /'production'=any\(ia\.environments\)[\s\S]*ia\.access_mode='contractual'/);
  assert.match(migration, /p_provider not in \('jev','groq','openai'/);
  // O JEV já cadastrado como custom continua válido.
  assert.match(migration, /'local','custom','internal','mcp'/);
});
