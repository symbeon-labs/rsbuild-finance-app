import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const view = readFileSync("app/components/finance/precificacao-view.tsx", "utf8");

test("âncora Como funciona pousa abaixo do header fixo", () => {
  const margin = view.match(/id="precificacao-como-funciona"[^>]*scrollMarginTop: (\d+)/);
  assert.ok(margin, "seção Como funciona sem scrollMarginTop");
  // topbar tem 68px; margem precisa passar dela com respiro
  assert.ok(Number(margin[1]) >= 96, `scrollMarginTop ${margin[1]}px fica sob o header`);
});

test("paginação deriva da página carregada e não trava em loading", () => {
  assert.match(view, /disabled=\{data\.page <= 1\} onClick=\{\(\) => setPage\(Math\.max\(1, data\.page - 1\)\)\}/);
  assert.match(view, /disabled=\{data\.page >= data\.totalPages\} onClick=\{\(\) => setPage\(Math\.min\(data\.totalPages, data\.page \+ 1\)\)\}/);
  assert.ok(!view.includes("disabled={loading || page"), "loading não pode desabilitar a paginação");
});

test("tabela rola dentro do painel sem estourar a viewport nem perder colunas", () => {
  assert.match(view, /overflowX: "auto", minWidth: 0, maxWidth: "100%"/);
  assert.match(view, /<table style=\{\{ width: "100%", minWidth: 1120,/);
  assert.match(view, /aria-label="Produtos do registro local"[^>]*minWidth: 0, maxWidth: "100%"/);
  for (const column of ["Código", "Descrição", "Família", "NCM", "EAN", "Custo CMC", "Últ. compra", "Margem CMC", "Sinal", "Ação"]) {
    assert.ok(view.includes(`"${column}"`), `coluna essencial sumiu: ${column}`);
  }
});
