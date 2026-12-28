import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const panel = readFileSync("app/components/finance/data-intake-panel.tsx", "utf8");

test("pastas derivam dos bancos mapeados do workspace, mesmo vazias", () => {
  assert.doesNotMatch(panel, /documents\.length === 0 \?/);
  assert.match(panel, /\/api\/financial-accounts\?organizationId=/);
  assert.match(panel, /const BANK_FOLDERS = Array\.from\(new Set\(\[\s*\.\.\.mappedBanks,/);
  assert.match(panel, /importedStatements\.map\(st => statementBank\(st\)\)/);
  assert.doesNotMatch(panel, /const BANK_FOLDERS = \["Itaú"/);
  assert.match(panel, /Nenhum banco mapeado neste workspace ainda/);
  assert.match(panel, /pastas dos bancos mapeados já estão prontas/);
});
