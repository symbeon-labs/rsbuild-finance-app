import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const root = process.cwd();
const tab = readFileSync(join(root, "app/components/finance/conciliacao/tab-unmatched.tsx"), "utf8");
const css = readFileSync(join(root, "app/globals.css"), "utf8");

test("ordem de processo: filtro acima do lote, lote acima da lista", () => {
  const batch = tab.indexOf('className="desk-batch"');
  const filters = tab.indexOf('className="desk-filters"');
  const list = tab.indexOf("Exatos primeiro");
  assert.ok(batch > -1 && filters > -1 && list > -1);
  assert.ok(filters < batch, "filtro monta o recorte antes do lote");
  assert.ok(batch < list, "lote preparado antes da lista");
  // Uma barra só: nada de ação de lote repetida no fim da página.
  assert.equal(tab.match(/Conciliação em lote por tipo de match/g)?.length, 1);
});

test("lote nasce do recorte filtrado, com contagem, total e exceções visíveis", () => {
  assert.match(tab, /batchScopeRecords\(filteredUnmatchedBank, batchSelectedIds\)/); assert.match(tab, /buildBatchPreparer\(batchScope, titleCandidatesByBankId\)/); assert.match(tab, /Fluxo completo da conciliação/); assert.match(tab, /Próximo passo:/);
  assert.match(tab, /Lote do recorte/);
  assert.match(tab, /\{group\.label\}/);
  assert.match(tab, /<strong>\{group\.count\}<\/strong>/);
  assert.match(tab, /\{formatCurrency\(group\.total\)\}/);
  assert.match(tab, /Revisão humana/);
  assert.match(tab, /o lote abaixo já reflete este filtro/);
});

test("barra fixa no topo e botões com alvo de toque no celular", () => {
  assert.match(css, /\.desk-batch\{position:sticky;top:8px/);
  assert.match(css, /\.desk-batch-button\{[^}]*min-height:64px/);
  assert.match(css, /@media \(max-width:760px\)\{[\s\S]*\.desk-batch-button\{flex:1 1 100%\}/);
});

test("prévia por grupo e confirmação única governada permanecem", () => {
  assert.match(tab, /Processo do lote/);
  assert.match(tab, /handleConfirmBatchPreparer\(pendingPreparer,/);
  assert.match(tab, /Revisão humana fica fora/);
  assert.match(tab, /item\.reason/);
});

test("grupos são botões selecionáveis com ícone, número em destaque e estado visível", () => {
  assert.match(tab, /aria-pressed=\{selected\}/);
  assert.match(tab, /desk-batch-group-icon/);
  assert.match(tab, /GROUP_ICONS/);
  assert.match(css, /\.desk-batch-group\{[^}]*min-height:64px[^}]*cursor:pointer/);
  assert.match(css, /\.desk-batch-group\.is-selected\{/);
  assert.match(css, /\.desk-batch-group:focus-visible\{/);
  assert.match(css, /\.desk-batch-group-numbers strong\{font-size:22px/);
});

test("primário único legível: subtítulo claro sobre o terracota e disabled sem sumir", () => {
  assert.match(tab, /desk-batch-button-text/);
  assert.match(css, /\.desk-batch-button-text small\{[^}]*color:rgba\(255,255,255,\.92\)/);
  assert.match(css, /\.desk-batch-button:disabled\{[^}]*opacity:1/);
  assert.match(tab, /desk-filters-clear/);
  assert.match(css, /\.desk-filters-clear\{min-height:44px\}/);
});
