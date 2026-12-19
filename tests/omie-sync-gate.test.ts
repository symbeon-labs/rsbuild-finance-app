import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { isOmieApiSyncEnabledForSlug } from "../lib/workspace-module-access";

const ROOT = process.cwd();

test("Omie API sync is enabled only for QA and sandbox workspaces", () => {
  assert.equal(isOmieApiSyncEnabledForSlug("mundo_sabor_qa"), true);
  assert.equal(isOmieApiSyncEnabledForSlug("hub_acai_qa"), true);
  assert.equal(isOmieApiSyncEnabledForSlug("mundo-sabor-sandbox"), true);

  assert.equal(isOmieApiSyncEnabledForSlug("mundo_sabor"), false);
  assert.equal(isOmieApiSyncEnabledForSlug("hub_acai"), false);
  assert.equal(isOmieApiSyncEnabledForSlug("rsbuild"), false);
  assert.equal(isOmieApiSyncEnabledForSlug(""), false);
  assert.equal(isOmieApiSyncEnabledForSlug(undefined), false);
});

test("Baixas, Torre de Controle, Omie card and API route display padlock and enforce QA gate", () => {
  const baixasSource = fs.readFileSync(
    path.join(ROOT, "app", "components", "finance", "baixas-view.tsx"),
    "utf8"
  );
  assert.ok(baixasSource.includes("omieApiSyncAvailable"));
  assert.ok(baixasSource.includes("🔒 Omie"));

  const headerSource = fs.readFileSync(
    path.join(ROOT, "app", "components", "executive", "torre-controle", "header.tsx"),
    "utf8"
  );
  assert.ok(headerSource.includes("omieApiSyncAvailable"));
  assert.ok(headerSource.includes("API Omie · Em desenvolvimento"));
  assert.ok(headerSource.includes('aria-disabled="true"'));

  const cardSource = fs.readFileSync(
    path.join(ROOT, "app", "components", "admin", "omie-integration-card.tsx"),
    "utf8"
  );
  assert.ok(cardSource.includes("apiSyncAvailable"));
  assert.ok(cardSource.includes("Sincronização direta via API em desenvolvimento"));

  const routeSource = fs.readFileSync(
    path.join(ROOT, "app", "api", "omie", "titles", "route.ts"),
    "utf8"
  );
  assert.ok(routeSource.includes("isOmieApiSyncEnabledForSlug"));
  assert.ok(routeSource.includes("omie_api_sync_in_development"));
});

test("title sync route enforces QA gate and persists extraction provenance", () => {
  const routeSource = fs.readFileSync(
    path.join(ROOT, "app", "api", "omie", "sync-titles", "route.ts"),
    "utf8"
  );
  assert.ok(routeSource.includes("isOmieApiSyncEnabledForSlug"));
  assert.ok(routeSource.includes('from("integration_runs")'));
  assert.ok(routeSource.includes('from("integration_records")'));
  assert.ok(routeSource.includes("source_extraction_id"));
  assert.ok(routeSource.includes("createHash"));
  assert.ok(routeSource.includes("Nenhuma consulta foi enviada ao Omie") === false || routeSource.includes("omie_extraction_audit_unavailable"));
});
