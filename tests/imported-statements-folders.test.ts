import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildImportedStatements } from "../lib/imported-statements";

// Novembro operacional real (2026-12-29): 2.469 movimentos em 8 lotes
// (Itaú 4, Safra 3, Bradesco 1), zero organization_documents. A pasta
// mostrava Safra · 1 porque a leitura cortava em 1.000 linhas.
const ACCOUNTS = [
  { id: "a1", name: "Itaú Unibanco · Conta 1", institution: "Itaú Unibanco", bank_code: "0341" },
  { id: "a2", name: "Itaú Unibanco · Conta 2", institution: "Itaú Unibanco", bank_code: "0341" },
  { id: "a3", name: "Itaú Unibanco · Conta 3", institution: "Itaú Unibanco", bank_code: "0341" },
  { id: "a4", name: "Itaú Unibanco · Conta 4", institution: "Itaú Unibanco", bank_code: "0341" },
  { id: "a5", name: "Banco Safra · Conta 5", institution: "Banco Safra", bank_code: "422" },
  { id: "a6", name: "Banco Safra · Conta 6", institution: "Banco Safra", bank_code: "422" },
  { id: "a7", name: "Banco Safra · Conta 7", institution: "Banco Safra", bank_code: "422" },
  { id: "a8", name: "Bradesco · Conta 8", institution: "Bradesco", bank_code: "237" }
];
const COUNTS = [366, 144, 91, 58, 1096, 650, 60, 4];

function novemberMovements() {
  return ACCOUNTS.flatMap((account, i) =>
    Array.from({ length: COUNTS[i] }, (_, n) => ({
      import_batch_id: `batch-${i + 1}`,
      account_id: account.id,
      // Bradesco: 3 em novembro + 1 em 01/12, competência segue novembro.
      transaction_date: i === 7 && n === 3 ? "2026-12-01" : "2026-11-15"
    }))
  );
}

test("pastas de novembro refletem os extratos importados: Itaú 4, Safra 3, Bradesco 1 (competência por movimento)", () => {
  const statements = buildImportedStatements({
    movements: novemberMovements(),
    accounts: ACCOUNTS,
    batches: ACCOUNTS.map((_, i) => ({ id: `batch-${i + 1}`, original_filename: `extrato-${i + 1}.ofx`, file_sha256: `sha-${i + 1}` })),
    archivedFileSha256: []
  });
  // Competência por movimento (lote 5): o movimento Bradesco de 01/12 não
  // fica preso em novembro — lote multi-mês aparece em cada mês.
  assert.equal(statements.length, 9);
  assert.equal(statements.reduce((sum, st) => sum + st.movements, 0), 2469);
  const bradescoDec = statements.find((st) => st.bankFolder === "Bradesco" && st.competence === "2026-12");
  assert.equal(bradescoDec?.movements, 1);
  const byBank = new Map<string, number>();
  for (const st of statements.filter((s) => s.competence === "2026-11")) {
    const folder = st.bankFolder ?? "null";
    byBank.set(folder, (byBank.get(folder) ?? 0) + 1);
  }
  assert.deepEqual(Object.fromEntries(byBank), { "Itaú": 4, Safra: 3, Bradesco: 1 });
  assert.ok(statements.every((st) => !st.hasOriginalFile));
});

test("arquivo original arquivado (hash do lote) não duplica a contagem", () => {
  const statements = buildImportedStatements({
    movements: novemberMovements(),
    accounts: ACCOUNTS,
    batches: ACCOUNTS.map((_, i) => ({ id: `batch-${i + 1}`, original_filename: `extrato-${i + 1}.ofx`, file_sha256: `sha-${i + 1}` })),
    archivedFileSha256: ["sha-5", "sha-6", "sha-7"]
  });
  assert.equal(statements.filter((st) => st.hasOriginalFile).length, 3);
  assert.equal(statements.filter((st) => !st.hasOriginalFile).length, 6);
});

test("banco vem da conta persistida, nunca do nome do arquivo", () => {
  const statements = buildImportedStatements({
    movements: [{ import_batch_id: "b1", account_id: "a5", transaction_date: "2026-11-10" }],
    accounts: ACCOUNTS,
    batches: [{ id: "b1", original_filename: "ITAU_extrato.ofx", file_sha256: null }],
    archivedFileSha256: []
  });
  assert.equal(statements[0].bankFolder, "Safra");
});

test("rota pagina leituras até o fim e isola por organização; painel nomeia ausência de arquivo", () => {
  const route = readFileSync("app/api/data-intake/route.ts", "utf8");
  assert.match(route, /readAll/);
  assert.match(route, /\.range\(from, to\)/);
  assert.doesNotMatch(route, /\.limit\(20000\)/);
  assert.equal((route.match(/\.eq\("organization_id", organizationId\)/g) ?? []).length, 4);
  const panel = readFileSync("app/components/finance/data-intake-panel.tsx", "utf8");
  assert.match(panel, /sem arquivo original arquivado/);
  assert.match(panel, /!st\.hasOriginalFile/);
});
