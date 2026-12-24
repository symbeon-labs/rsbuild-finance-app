import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  CATALOG_STATUS_LABEL,
  CHILD_STATE_LABEL,
  capabilityLabel,
  deriveCatalogStatus,
  deriveChildren,
  deriveIntelligenceFunctionStatus,
  deriveMotherPresence,
  motherPrimaryLabel,
  proposalNextStepLabel,
  proposalOriginLabel,
  proposalTargetSection
} from "../lib/agent-layer";

const NOW = new Date("2026-12-23T22:00:00Z");

test("mãe: acordada/dormindo pelo último despertar, primário conforme estado", () => {
  assert.equal(deriveMotherPresence({ lastWakeAt: "2026-12-23T08:00:00Z", now: NOW }), "acordada");
  assert.equal(deriveMotherPresence({ lastWakeAt: "2026-12-20T08:00:00Z", now: NOW }), "dormindo");
  assert.equal(deriveMotherPresence({ lastWakeAt: null, now: NOW }), "sem_registro");
  assert.equal(deriveMotherPresence({ lastWakeAt: "lixo", now: NOW }), "sem_registro");
  assert.equal(motherPrimaryLabel("acordada", false), "Consultar decisão");
  assert.equal(motherPrimaryLabel("dormindo", false), "Despertar");
  assert.equal(motherPrimaryLabel("sem_registro", false), "Despertar");
});

test("inteligência por função: executável só atribuída + verificada, via proposta", () => {
  assert.equal(
    deriveIntelligenceFunctionStatus({ assigned: true, credentialVerified: true }),
    "executavel_via_proposta"
  );
  assert.equal(
    deriveIntelligenceFunctionStatus({ assigned: true, credentialVerified: false }),
    "atribuida_sem_verificacao"
  );
  assert.equal(
    deriveIntelligenceFunctionStatus({ assigned: false, credentialVerified: true }),
    "nao_atribuida"
  );
  assert.equal(
    deriveIntelligenceFunctionStatus({ assigned: null, credentialVerified: false }),
    "sem_leitura"
  );
});

test("catálogo: atribuído+verificado não é 'não executável'; só catálogo é", () => {
  const jevLike = deriveCatalogStatus({
    status: "registered",
    hasActiveAssignment: true,
    hasVerifiedCredential: true
  });
  assert.equal(jevLike, "atribuido_verificado");
  assert.doesNotMatch(CATALOG_STATUS_LABEL[jevLike], /não executável/);

  const guardianLike = deriveCatalogStatus({
    status: "registered",
    hasActiveAssignment: false,
    hasVerifiedCredential: false
  });
  assert.equal(guardianLike, "so_catalogo");
  assert.match(CATALOG_STATUS_LABEL[guardianLike], /não executável/);

  assert.equal(
    deriveCatalogStatus({ status: "registered", hasActiveAssignment: true, hasVerifiedCredential: false }),
    "atribuido_sem_verificacao"
  );
  assert.equal(
    deriveCatalogStatus({ status: "disabled", hasActiveAssignment: true, hasVerifiedCredential: true }),
    "desativado"
  );
});

test("filhos: QA Mundo do Sabor é próximo a ligar, nunca fingido ativo", () => {
  const children = deriveChildren({
    organizations: [
      { id: "mae", slug: "rsbuild", displayName: "RSBUILD", environment: "production" },
      { id: "qa", slug: "mundo_sabor_qa", displayName: "Mundo do Sabor QA", environment: "qa" },
      { id: "op", slug: "mundo_sabor", displayName: "Mundo do Sabor", environment: "production" },
      { id: "hub", slug: "hub_acai", displayName: "Hub Açaí", environment: "production" }
    ],
    grants: [
      { agentId: "rubi", organizationId: "op", status: "active", expiresAt: "2027-03-19T00:00:00Z", dailyTokenBudget: 200000 },
      { agentId: "rubi", organizationId: "qa", status: "active", expiresAt: "2027-03-19T00:00:00Z", dailyTokenBudget: 200000 }
    ],
    proposals: [
      { id: "p1", organizationId: "op", title: "Revisar", status: "pending", requestedAt: "2026-12-23T10:00:00Z" },
      { id: "p2", organizationId: "op", title: "Antiga", status: "approved", requestedAt: "2026-12-22T10:00:00Z" }
    ],
    credentials: [{ organizationId: "op", status: "verified" }],
    now: NOW
  });
  assert.equal(children.length, 3, "mãe não é filha de si mesma");
  const qa = children.find((c) => c.organization.id === "qa")!;
  assert.equal(qa.nextToConnect, true);
  assert.notEqual(qa.state, "operando");
  assert.match(CHILD_STATE_LABEL[qa.state], /ainda não ativo/);
  assert.match(qa.promotionGate, /QA/);
  const op = children.find((c) => c.organization.id === "op")!;
  assert.equal(op.state, "operando");
  assert.equal(op.pendingProposals, 1);
  assert.equal(op.lastProposal?.id, "p1");
  const hub = children.find((c) => c.organization.id === "hub")!;
  assert.equal(hub.state, "sem_concessao");
  assert.equal(children[0].organization.id, "qa", "próximo a ligar vem primeiro");
});

test("filho com concessão expirada não opera", () => {
  const [child] = deriveChildren({
    organizations: [{ id: "op", slug: "mundo_sabor", displayName: "Mundo do Sabor", environment: "production" }],
    grants: [{ agentId: "rubi", organizationId: "op", status: "active", expiresAt: "2026-01-01T00:00:00Z" }],
    proposals: [],
    credentials: [{ organizationId: "op", status: "verified" }],
    now: NOW
  });
  assert.notEqual(child.state, "operando");
});

test("proposta: origem, próximo passo, aprovado ≠ executado e seção alvo", () => {
  assert.equal(proposalOriginLabel({ payload: { source: "decisao" }, agentName: "Rubi" }), "Decisão da Rubi Central");
  assert.match(
    proposalNextStepLabel({ status: "approved", payload: { action: "revisar_concessoes" } }),
    /Aprovado ≠ executado/
  );
  assert.match(
    proposalNextStepLabel({ status: "pending", payload: { action: "completar_credenciais" } }),
    /Configuração RSBUILD/
  );
  assert.equal(proposalTargetSection({ payload: { action: "revisar_propostas_pendentes" } }), "agents-proposals");
  assert.equal(proposalTargetSection({ payload: { action: "revisar_concessoes" } }), "agents-grants");
  assert.equal(proposalTargetSection({ payload: { action: "completar_credenciais" } }), "agents-configuration");
  assert.equal(proposalTargetSection({ payload: {} }), null);
});

test("capacidade em linguagem funcional, chave crua fora do rótulo", () => {
  assert.equal(capabilityLabel("reconcile_bank_statement"), "Conciliar extrato bancário");
  assert.equal(capabilityLabel("ler_acessos_auditoria"), "Ler acessos e auditoria");
  assert.doesNotMatch(capabilityLabel("build_batch_settlement"), /_/);
});

test("UI: núcleos curtos, painéis focados e Configuração recolhida no fim", () => {
  const ui = readFileSync("app/components/admin/agents-governance-view.tsx", "utf8");
  for (const label of ["Rubi Central", "Workspaces", "Decisão", "Conversa", "Propostas", "Concessões", "Memória", "Auditoria"]) {
    assert.match(ui, new RegExp(`label: "${label}"`), label);
  }
  for (const id of ["agents-mae", "agents-workspaces", "agents-inteligencias", "agents-proposals", "agents-grants", "agents-brain", "agents-auditoria", "agents-configuration"]) {
    assert.match(ui, new RegExp(`id="${id}"`), id);
  }
  assert.ok(
    ui.indexOf('id="agents-configuration"') > ui.indexOf('id="agents-auditoria"'),
    "Configuração RSBUILD é o último painel"
  );
  assert.match(ui, /Cliente nunca fala com a Rubi Central/);
  assert.match(ui, /Próximo a ligar/);
  assert.match(ui, /Aprovado ≠ executado/);
  assert.match(ui, /Abrir seção alvo/);
  assert.match(ui, /prefers-reduced-motion/);
  assert.match(ui, /:focus-visible/);
  // Aprovar continua abrindo a seção alvo e nada executa no clique.
  assert.match(ui, /json\.nextStep \?\? \(proposal \? proposalTargetSection/);
  assert.match(ui, /Nada foi executado — abrindo a seção alvo/);
  // Formulário de credencial preservado, com regressão de modelo por provedor.
  assert.match(ui, /nextCredentialModel\(\{ currentProvider: credProvider, nextProvider, currentModel: credModel \}\)/);
  assert.match(ui, /Jev \(decisor\)/);
});

test("torre: catálogo/atribuição/conexões recolhidos dentro da camada", () => {
  const tower = readFileSync("app/workspaces/control-tower-workspace.tsx", "utf8");
  const agentsSection = tower.slice(tower.indexOf('section === "agentes"'));
  assert.match(agentsSection, /<AgentsGovernanceView canDecide>/);
  assert.ok(
    agentsSection.indexOf("<ControlledAgentIntegrationsPanel />") >
      agentsSection.indexOf("<AgentsGovernanceView canDecide>")
  );
  assert.ok(
    agentsSection.indexOf("</AgentsGovernanceView>") >
      agentsSection.indexOf("<IntelligenceGovernancePanel />")
  );
});

test("catálogo: status derivado e Desativar compacto com alvo ≥44px", () => {
  const panel = readFileSync("app/components/admin/controlled-agent-integrations-panel.tsx", "utf8");
  assert.match(panel, /deriveCatalogStatus/);
  assert.match(panel, /CATALOG_STATUS_LABEL\[deriveCatalogStatus/);
  assert.doesNotMatch(panel, /Registrado · não executável/);
  assert.match(panel, /minHeight:44[\s\S]{0,140}?>Desativar<\/button>/);
  const governance = readFileSync("app/components/admin/intelligence-governance-panel.tsx", "utf8");
  assert.match(governance, /minHeight:44[\s\S]{0,140}?>Revogar<\/button>/);
});
