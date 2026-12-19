import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  configEntries,
  describeQaOperationalPair,
  isQaToOperationalPromotionImplemented
} from "../lib/environment-layers";
import {
  RESERVED_ORGANIZATION_SLUGS,
  buildOrganizationProvisionPlan
} from "../lib/organization-provisioning";
import {
  isCanonicalOrganizationSlug,
  operationalSlugForQa,
  organizationWorkspaceKind
} from "../lib/organization-slug";

const ROOT = process.cwd();

test("o slug canônico aceita os workspaces atuais e recusa hífen", () => {
  for (const slug of ["rsbuild", "hub_acai", "mundo_sabor", "hub_acai_qa", "mundo_sabor_qa"]) {
    assert.equal(isCanonicalOrganizationSlug(slug), true);
  }
  assert.equal(isCanonicalOrganizationSlug("mundo-do-sabor"), false);
  assert.equal(isCanonicalOrganizationSlug("Mundo"), false);
  assert.equal(isCanonicalOrganizationSlug("a"), false);
});

test("o par QA remove só o sufixo final", () => {
  assert.equal(operationalSlugForQa("mundo_sabor_qa"), "mundo_sabor");
  assert.equal(operationalSlugForQa("hub_acai_qa"), "hub_acai");
  assert.equal(operationalSlugForQa("mundo_sabor"), null);
  assert.equal(operationalSlugForQa("rsbuild_qa_alpha"), null);
  assert.deepEqual(describeQaOperationalPair("mundo_sabor_qa"), {
    qaSlug: "mundo_sabor_qa",
    operationalSlug: "mundo_sabor"
  });
});

test("o rótulo do Mundo do Sabor operacional continua indústria e o QA continua QA", () => {
  assert.equal(organizationWorkspaceKind("mundo_sabor"), "industry");
  assert.equal(organizationWorkspaceKind("mundo_sabor_qa"), "qa");
  assert.equal(organizationWorkspaceKind("hub_acai"), "distribution");
  assert.equal(organizationWorkspaceKind("rsbuild"), "holding");
  assert.equal(organizationWorkspaceKind("nova_empresa"), "company");
});

test("o plano de provisionamento não altera workspace reservado e não copia cadastro", () => {
  const reserved = buildOrganizationProvisionPlan({
    slug: "mundo_sabor",
    legalName: "Mundo do Sabor",
    displayName: "Mundo do Sabor"
  });
  assert.equal(reserved.ok, false);

  const plan = buildOrganizationProvisionPlan({
    slug: "Nova_Empresa",
    legalName: "Nova Empresa Ltda",
    displayName: "Nova Empresa",
    ownerEmail: "owner@empresa.com"
  });
  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  assert.equal(plan.slug, "nova_empresa");
  assert.equal(plan.environment, "production");
  const qaPlan = buildOrganizationProvisionPlan({ slug: "empresa_qa", legalName: "Empresa QA Ltda", displayName: "Empresa QA", environment: "qa" });
  assert.equal(qaPlan.ok, true);
  if (qaPlan.ok) assert.equal(qaPlan.environment, "qa");
  assert.equal(plan.steps.some((step) => step.id === "omie"), true);
  assert.equal(plan.steps.some((step) => /Não copie o cadastro do Mundo do Sabor/.test(step.detail)), true);
});

test("as camadas separam código global, template e dado do tenant", () => {
  assert.equal(isQaToOperationalPromotionImplemented(), false);
  assert.equal(configEntries("global").some((entry) => entry.id === "reconciliation-engine"), true);
  assert.equal(configEntries("global").some((entry) => entry.id === "dre-chart"), true);
  assert.equal(configEntries("template").some((entry) => entry.id === "new-organization-checklist"), true);
  assert.equal(configEntries("tenant").some((entry) => entry.id === "bank-accounts"), true);
  assert.equal(configEntries("tenant").some((entry) => entry.promotion === "deploy"), false);
});

test("a entrada deixa a lista fixa e o diff não grava nem imprime segredo", () => {
  const page = fs.readFileSync(path.join(ROOT, "app/page.tsx"), "utf8");
  assert.match(page, /isCanonicalOrganizationSlug/);
  assert.doesNotMatch(page, /validOrganizationSlugs/);

  const script = fs.readFileSync(path.join(ROOT, "scripts/provision-organization.mjs"), "utf8");
  for (const slug of RESERVED_ORGANIZATION_SLUGS) assert.match(script, new RegExp(slug));
  assert.match(script, /if \(!input\.apply\)/);
  assert.match(script, /confirm-host/);
  assert.match(script, /execution_environment: plan.environment/);
  assert.match(script, /--environment production\\|qa\\|sandbox/);

  const sql = fs.readFileSync(path.join(ROOT, "scripts/diff-qa-operacional.sql"), "utf8")
    .replace(/--.*$/gm, "");
  assert.match(sql, /regexp_replace\(qa\.slug, '_qa\$', ''\)/);
  assert.doesNotMatch(sql, /\b(insert|update|delete|truncate|alter|drop|create|grant|revoke)\b/i);
  assert.doesNotMatch(sql, /app_secret|app_key(?!_hint)/);
});
