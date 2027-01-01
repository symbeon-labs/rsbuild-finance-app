import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const migration = readFileSync(
  "supabase/migrations/20270123000000_motor_estorno_reemissao.sql", "utf8");

test("estorno/reemissão: guardas vivem no servidor (migration)", () => {
  for (const guard of [
    "inherit_exported_mark",
    "export_reemission_after_reversal",
    "movement_not_pending",
    "title_already_conferenced",
    "interest_minor",
    "settlement_interest_minor = greatest(0,",
  ]) {
    assert.ok(migration.includes(guard), `migration sem guarda ${guard}`);
  }
  // Conjunto unitário é conjunto válido na conferência.
  assert.match(migration, /coalesce\(cardinality\(v_title_ids\), 0\) < 1/);
  // Herança da marca nas três portas de baixa: vinculada, manual, DDA.
  assert.equal(
    migration.split("perform private.inherit_exported_mark(").length - 1, 3);
  const pgtap = readFileSync(
    "supabase/tests/motor_estorno_reemissao.test.sql", "utf8");
  assert.match(pgtap, /plan\(14\)/);
  assert.match(pgtap, /rollback;/);
});

test("estorno/reemissão: rotas nomeiam o motivo e a prévia vê o fato", () => {
  const decisions = readFileSync(
    "app/api/reconciliation-decisions/route.ts", "utf8");
  assert.match(decisions, /evidenceTitleIds\.length < 1/);
  assert.match(decisions, /movement_not_pending/);

  const manual = readFileSync(
    "app/api/reconciliation/manual-settlements/route.ts", "utf8");
  assert.match(manual, /title_already_conferenced/);

  // Prévia do retorno: re-baixa de título exportado+estornado entra como
  // já exportada (fato), e componente da linha manda sobre o do título.
  const retorno = readFileSync(
    "app/api/omie/return-spreadsheet/route.ts", "utf8");
  assert.match(retorno, /reemissionTitleIds/);
  assert.match(retorno, /rowComponents\(settlement, fields\)/);
  assert.match(retorno, /rowComponents\(allocation, fields\)/);
  assert.match(retorno, /exportada, estornada e re-baixada/);
});
