import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = process.cwd();
const tab = readFileSync(join(root, "app/components/finance/conciliacao/tab-unmatched.tsx"), "utf8");
const css = readFileSync(join(root, "app/globals.css"), "utf8");

test("barra de lote fica no topo da mesa, antes dos filtros e da lista", () => {
  const batch = tab.indexOf('className="desk-batch"');
  const filters = tab.indexOf('className="desk-filters"');
  const list = tab.indexOf("Exatos primeiro");
  assert.ok(batch > -1 && filters > -1 && list > -1);
  assert.ok(batch < filters, "lote antes dos filtros");
  assert.ok(filters < list, "filtros preparam o recorte antes da lista");
  // Uma barra só: nada de ação de lote repetida no fim da página.
  assert.equal(tab.match(/Conciliação em lote por tipo de match/g)?.length, 1);
});

test("lote nasce do recorte filtrado, com contagem, total e exceções visíveis", () => {
  assert.match(tab, /buildBatchPreparer\(filteredUnmatchedBank, titleCandidatesByBankId\)/);
  assert.match(tab, /Lote do recorte/);
  assert.match(tab, /\{group\.label\} \(\{group\.count\}\) · \{formatCurrency\(group\.total\)\}/);
  assert.match(tab, /Revisão humana/);
  assert.match(tab, /o lote no topo já reflete este filtro/);
});

test("barra fixa no topo e botões com alvo de toque no celular", () => {
  assert.match(css, /\.desk-batch\{position:sticky;top:8px/);
  assert.match(css, /\.desk-batch-button\{[^}]*min-height:44px/);
  assert.match(css, /@media \(max-width:760px\)\{[\s\S]*\.desk-batch-button\{flex:1 1 100%\}/);
});

test("prévia por grupo e confirmação única governada permanecem", () => {
  assert.match(tab, /Preparador de lotes · prévia por grupo/);
  assert.match(tab, /handleConfirmBatchPreparer\(pendingPreparer\)/);
  assert.match(tab, /Revisão humana fica fora/);
  assert.match(tab, /item\.reason/);
});
