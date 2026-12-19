import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  buildContextualWorkspaceMap,
  buildLocalRubiAssistReply,
  canAccessRubiAdvancedChannel,
  resolveContextualSkills
} from "../lib/rubi-context";

const ROOT = process.cwd();

test("Holding RSBUILD receives JEV orchestration and holding skills only", () => {
  const skills = resolveContextualSkills({
    organizationSlug: "rsbuild",
    companyName: "RSBUILD Inovação",
    currentSection: "agentes",
    userEmail: "neo.sh1w4@gmail.com"
  });

  const ids = skills.map((s) => s.id);
  assert.equal(ids[0], "skill-jev-holding");
  assert.ok(ids.includes("skill-holding-portfolio"));
  assert.ok(ids.includes("skill-identity-audit"));
  assert.ok(!ids.includes("skill-dre-review"));
  assert.ok(!ids.includes("skill-logistics-proof"));
});

test("Operational workspace without logistics excludes logistics skills and prioritizes active screen", () => {
  const skills = resolveContextualSkills({
    organizationSlug: "mundo_sabor_qa",
    companyName: "Mundo do Sabor QA",
    currentSection: "relatorios",
    enabledModules: {
      finance: true,
      reconciliation: true,
      logistics: false,
      audit: true
    }
  });

  const ids = skills.map((s) => s.id);
  assert.equal(ids[0], "skill-dre-review");
  assert.ok(!ids.includes("skill-logistics-proof"));
  assert.ok(!ids.includes("skill-jev-holding"));
});

test("Operational workspace with logistics prioritizes logistics skill on canhotos screen", () => {
  const skills = resolveContextualSkills({
    organizationSlug: "hub_acai",
    companyName: "Hub Açaí",
    currentSection: "canhotos",
    enabledModules: {
      finance: true,
      reconciliation: true,
      logistics: true,
      audit: true
    }
  });

  assert.equal(skills[0]?.id, "skill-logistics-proof");
});

test("Workspace map dynamically filters steps by enabledModules and removes stale Ciclo 01 / RS Guardião copy", () => {
  const qaSteps = buildContextualWorkspaceMap({
    organizationSlug: "mundo_sabor_qa",
    companyName: "Mundo do Sabor QA",
    enabledModules: {
      finance: true,
      reconciliation: true,
      logistics: false,
      audit: true
    }
  });

  assert.ok(!qaSteps.some((s) => s.id === "tenant-logistics"));
  assert.ok(qaSteps.some((s) => s.targetSection === "torre-controle"));

  const hubSteps = buildContextualWorkspaceMap({
    organizationSlug: "hub_acai",
    companyName: "Hub Açaí",
    enabledModules: {
      finance: true,
      reconciliation: true,
      logistics: true,
      audit: true
    }
  });

  assert.ok(hubSteps.some((s) => s.id === "tenant-logistics"));

  const serialized = JSON.stringify([...qaSteps, ...hubSteps]);
  assert.ok(!serialized.includes("RS Guardião"));
  assert.ok(!serialized.includes("Em validação"));
  assert.ok(!serialized.includes("Ciclo 01"));
});

test("Local contextual brief stays grounded in current workspace and section", () => {
  const result = buildLocalRubiAssistReply("Revisar DRE", {
    organizationSlug: "mundo_sabor_qa",
    companyName: "Mundo do Sabor QA",
    currentSection: "relatorios",
    enabledModules: {
      finance: true,
      reconciliation: false,
      logistics: false,
      audit: true
    }
  });

  assert.equal(result.mode, "local_context");
  assert.ok(result.reply.includes("Mundo do Sabor QA"));
  assert.ok(result.reply.includes("Resultado de Caixa"));
  assert.equal(result.suggestedSection, "relatorios");
});

test("UI contracts keep scrollable ProductTourModal sizing and contextual Rubi channel menu", () => {
  const modalSource = fs.readFileSync(
    path.join(ROOT, "app", "components", "shell", "product-tour-modal.tsx"),
    "utf8"
  );
  assert.ok(modalSource.includes('maxHeight: "min(88dvh, 660px)"'));
  assert.ok(modalSource.includes('overflowY: "auto"'));

  const rubiSource = fs.readFileSync(
    path.join(ROOT, "app", "components", "ai", "ai-pet-button.tsx"),
    "utf8"
  );
  assert.ok(rubiSource.includes("Canal Operacional"));
  assert.ok(rubiSource.includes("canAccessRubiAdvancedChannel(userEmail)"));
  assert.ok(rubiSource.includes("canUseAdvancedChannel &&"));
  assert.ok(rubiSource.includes("Mapa do Workspace"));
  assert.ok(rubiSource.includes("Guias de Ajuda"));
  assert.ok(!rubiSource.includes("Guia Ciclo 01"));
});

test("Rubi advanced governance stays allowlisted while operational API is tenant-membership scoped", () => {
  assert.equal(canAccessRubiAdvancedChannel("neo.sh1w4@gmail.com"), true);
  assert.equal(canAccessRubiAdvancedChannel(" NEO.SH1W4@GMAIL.COM "), true);
  assert.equal(canAccessRubiAdvancedChannel("vitorhughes1@gmail.com"), false);
  assert.equal(canAccessRubiAdvancedChannel("financeiro@mundodosabor.com"), false);
  assert.equal(canAccessRubiAdvancedChannel("flavio@rs2build.com.br"), false);
  assert.equal(canAccessRubiAdvancedChannel(null), false);
  assert.equal(canAccessRubiAdvancedChannel(undefined), false);

  const assistRoute = fs.readFileSync(
    path.join(ROOT, "app", "api", "rubi", "assist", "route.ts"),
    "utf8"
  );
  assert.ok(!assistRoute.includes("canAccessRubiAdvancedChannel(user.email)"));
  assert.ok(assistRoute.includes('from("organization_memberships")'));
  assert.ok(assistRoute.includes("loadVerifiedContext"));
  assert.ok(assistRoute.includes("verified ?? undefined"));

  const petButton = fs.readFileSync(
    path.join(ROOT, "app", "components", "ai", "ai-pet-button.tsx"),
    "utf8"
  );
  assert.ok(petButton.includes('organizationSlug === "rsbuild"'));
  assert.ok(petButton.includes("Boolean(organizationId && userRole)"));
});

test("Holding AI governance map and skills are hidden from non-allowlisted users", () => {
  const context = {
    organizationSlug: "rsbuild",
    companyName: "RSBUILD Inovação",
    currentSection: "workspace",
    userEmail: "flavio@example.com"
  };
  const map = buildContextualWorkspaceMap(context);
  const skills = resolveContextualSkills(context);
  const localReply = buildLocalRubiAssistReply("Quais skills e APIs estão conectadas?", context);

  const serialized = JSON.stringify({ map, skills, reply: localReply.reply });
  assert.ok(!map.some((step) => step.id === "holding-agents"));
  assert.deepEqual(skills, []);
  assert.ok(!serialized.includes("intelligence_registry"));
  assert.ok(!serialized.includes("JEV"));
  assert.ok(!serialized.includes("LLM"));
});

test("Allowlisted owner retains the private AI governance map and skills", () => {
  const context = {
    organizationSlug: "rsbuild",
    companyName: "RSBUILD Inovação",
    currentSection: "agentes",
    userEmail: " NEO.SH1W4@GMAIL.COM "
  };
  const map = buildContextualWorkspaceMap(context);
  const skills = resolveContextualSkills(context);

  assert.ok(map.some((step) => step.id === "holding-agents"));
  assert.ok(skills.some((skill) => skill.id === "skill-jev-holding"));
});


test("Diagnostic inbox read model hides platform identity without deleting operational history", () => {
  const source = fs.readFileSync(
    path.join(ROOT, "app", "api", "diagnostic-inbox", "route.ts"),
    "utf8"
  );

  assert.ok(source.includes('const MASTER_EMAIL = "neo.sh1w4@gmail.com"'));
  assert.ok(source.includes("members,"));
  assert.ok(source.includes("resolvedMembers.some((member) => member.lookupFailed)"));
  assert.ok(source.includes("Do not fall back to raw user IDs"));
  assert.ok(!source.includes("members: visibleMembers"));
  assert.ok(source.includes("assignment.assigned_to !== masterUserId"));
  assert.ok(source.includes("assignment.assigned_by === masterUserId ? null"));
  assert.ok(source.includes("note.author_id === masterUserId ? null"));
});

test("Client project access read model hides platform identity and fails closed on unresolved identities", () => {
  const source = fs.readFileSync(
    path.join(ROOT, "app", "api", "project-access", "route.ts"),
    "utf8"
  );

  assert.ok(source.includes('const MASTER_EMAIL = "neo.sh1w4@gmail.com"'));
  assert.ok(source.includes("if (project.client_organization_id)"));
  assert.ok(source.includes("userError || !data.user"));
  assert.ok(source.includes("resolved.filter((entry) => !entry.isMaster)"));
  assert.ok(source.includes("members: visibleMembers"));
  assert.ok(source.includes("project_access_unavailable"));
});

test("Conciliation audit skill is prioritized on conciliacao screen and gated by reconciliation module", () => {
  const onConciliacao = resolveContextualSkills({
    organizationSlug: "mundo_sabor_qa",
    companyName: "Mundo do Sabor QA",
    currentSection: "conciliacao",
    enabledModules: { finance: true, reconciliation: true, logistics: false, audit: true }
  });
  assert.equal(onConciliacao[0]?.id, "skill-reconciliation-audit");
  assert.equal(onConciliacao[0]?.targetSection, "conciliacao");

  const disabled = resolveContextualSkills({
    organizationSlug: "mundo_sabor_qa",
    companyName: "Mundo do Sabor QA",
    currentSection: "conciliacao",
    enabledModules: { finance: true, reconciliation: false, logistics: false, audit: true }
  });
  assert.equal(disabled.some((skill) => skill.id === "skill-reconciliation-audit"), false);
});
