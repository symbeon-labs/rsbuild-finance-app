import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  PROVENANCE_RECORD_OUTCOME,
  buildProvenanceEvidence,
  hashNormalizedTitle,
  isMissingColumnError,
  provenanceRunStatus,
  upsertFallbackAttempts,
} from "../lib/omie/extraction-provenance";
import type { SyncedTitleRow } from "../lib/omie/title-sync";

const ROOT = process.cwd();

function row(overrides: Partial<SyncedTitleRow> = {}): SyncedTitleRow {
  return {
    organization_id: "org-1",
    document_number: "123",
    due_date: "2026-12-31",
    issue_date: null,
    amount_minor: 1000,
    paid_amount_minor: 0,
    balance_minor: 1000,
    category: "Fornecedores",
    bank_account: null,
    source_system: "omie_api",
    source_reference: "omie:payable:42",
    deduplication_key: "omie:payable:42",
    status: "open",
    notes: "",
    counterparty_code: 7,
    counterparty_name: "Fornecedor",
    counterparty_legal_name: "Fornecedor Comercio Ltda",
    counterparty_doc: null,
    installment: null,
    registration_date: null,
    forecast_date: null,
    document_type_code: null,
    category_code: null,
    bank_account_code: null,
    integration_code: null,
    omie_observation: null,
    installment_number: null,
    installment_count: null,
    settlement_interest_minor: null,
    settlement_fine_minor: null,
    settlement_discount_minor: null,
    settlement_observation: null,
    ...overrides,
  };
}

function checkValues(sql: string, column: string): string[] {
  const match = sql.match(new RegExp(`${column}[^)]*check \\(${column} in \\(([^)]+)\\)\\)`));
  assert.ok(match, `check de ${column} encontrado no schema`);
  return [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

test("valores de proveniência respeitam os checks reais do schema (regressão #274)", () => {
  const schema = fs.readFileSync(
    path.join(ROOT, "supabase", "migrations", "20261104210850_d02_managed_persistence.sql"),
    "utf8"
  );
  const runsTable = schema.slice(schema.indexOf("create table public.integration_runs"));
  const recordsTable = schema.slice(schema.indexOf("create table public.integration_records"));
  const runStatuses = checkValues(runsTable, "status");
  const outcomes = checkValues(recordsTable, "outcome");

  // A PR #274 escrevia 'completed'/'accepted': o banco rejeita os dois.
  assert.ok(!runStatuses.includes("completed"));
  assert.ok(!outcomes.includes("accepted"));

  for (const status of ["running", provenanceRunStatus(true), provenanceRunStatus(false), "failed"]) {
    assert.ok(runStatuses.includes(status), `status ${status} aceito pelo schema`);
  }
  assert.ok(outcomes.includes(PROVENANCE_RECORD_OUTCOME));
  assert.equal(provenanceRunStatus(true), "succeeded");
  assert.equal(provenanceRunStatus(false), "partial");
});

test("evidência por título carrega run, id externo, hash e disposition", () => {
  const [evidence] = buildProvenanceEvidence("org-1", "run-1", "payable", [row()]);
  assert.equal(evidence.organization_id, "org-1");
  assert.equal(evidence.integration_run_id, "run-1");
  assert.equal(evidence.external_record_id, "omie:payable:42");
  assert.equal(evidence.outcome, "matched");
  assert.match(evidence.payload_hash, /^[a-f0-9]{64}$/);
  assert.equal(evidence.details.disposition, "accepted");
  assert.equal(evidence.details.deduplication_key, "omie:payable:42");
});

test("hash do título normalizado é estável e sensível a atributo", () => {
  assert.equal(hashNormalizedTitle(row()), hashNormalizedTitle(row()));
  assert.notEqual(hashNormalizedTitle(row()), hashNormalizedTitle(row({ amount_minor: 1001 })));
});

test("coluna ausente pré-migration é detectada sem mascarar outro erro", () => {
  assert.equal(isMissingColumnError({ code: "PGRST204", message: "column missing" }), true);
  assert.equal(isMissingColumnError({ code: "42703", message: "column does not exist" }), true);
  assert.equal(isMissingColumnError({ code: "23505", message: "duplicate key" }), false);
  assert.equal(isMissingColumnError(null), false);
});

test("rota abre run antes do Omie, usa gate da main e fecha a trilha", () => {
  const route = fs.readFileSync(
    path.join(ROOT, "app", "api", "omie", "sync-titles", "route.ts"),
    "utf8"
  );
  assert.ok(route.includes("requireOmieGate"), "gate servidor já existente na main");
  assert.ok(route.includes("claimOmieSyncLock"), "lock no banco abre o run");
  assert.ok(route.includes('from("integration_records")'));
  assert.ok(route.includes("source_extraction_id"));
  assert.ok(fs.readFileSync(path.join(ROOT, "lib", "api", "omie-sync-lock.ts"), "utf8").includes("omie_sync_lock_unavailable"));
  assert.ok(!route.includes('"completed"'), "sem status que o schema rejeita");
  assert.ok(
    route.indexOf("claimOmieSyncLock(admin") < route.indexOf("fetchOmieEnrichment(credentials);\n    const payables"),
    "run criado antes da extração de títulos"
  );
});

test("migration de proveniência é posterior à última da main e usa FK composta", () => {
  const migrations = fs.readdirSync(path.join(ROOT, "supabase", "migrations")).sort();
  const provenance = migrations.filter((name) => name.includes("omie_extraction_provenance"));
  assert.deepEqual(provenance, ["20261226000000_omie_extraction_provenance.sql"]);
  const sql = fs.readFileSync(path.join(ROOT, "supabase", "migrations", provenance[0]), "utf8");
  assert.ok(sql.includes("foreign key (organization_id, source_extraction_id)"));
  assert.ok(sql.includes("references public.integration_runs(organization_id, id)"));
});

test("fallback remove só a coluna ausente: sem proveniência, campos novos gravam", () => {
  const attempts = upsertFallbackAttempts({
    code: "PGRST204",
    message: "Could not find the 'source_extraction_id' column of 'payable_titles' in the schema cache",
  });
  assert.deepEqual(attempts[0], ["source_extraction_id"]);
  assert.ok(!attempts[0].includes("registration_date"), "campos novos não são removidos junto");
  const returnAttempts = upsertFallbackAttempts({
    code: "PGRST204",
    message: "Could not find the 'registration_date' column in the schema cache",
  });
  assert.ok(returnAttempts[0].includes("registration_date"));
  assert.ok(!returnAttempts[0].includes("source_extraction_id"));
  // Sem a migration da razão social, só ela sai do upsert.
  const legalAttempts = upsertFallbackAttempts({
    code: "PGRST204",
    message: "Could not find the 'counterparty_legal_name' column of 'payable_titles' in the schema cache",
  });
  assert.deepEqual(legalAttempts[0], ["counterparty_legal_name"]);
});
