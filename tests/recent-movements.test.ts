import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { FinancialRecord } from "../lib/finance";
import {
  DEFAULT_RECENT_FILTERS,
  filterRecentMovements,
  hasActiveRecentFilters,
  recentCategories,
  recentRangeLabel
} from "../lib/recent-movements";

const base: FinancialRecord = {
  id: "1", date: "2026-12-20", description: "RESUMO VENDAS SAFRAPAY", amount: 100,
  direction: "entrada", category: "Vendas", source: "OFX", status: "pendente", bankName: "Banco Safra"
};
const records: FinancialRecord[] = [
  base,
  { ...base, id: "2", date: "2026-12-28", description: "Pagamento fornecedor Açaí", amount: 40, direction: "saída", category: "Compras" },
  { ...base, id: "3", date: "2026-11-05", description: "Tarifa bancária", amount: 10, direction: "saída", category: "" },
  { ...base, id: "4", date: "2026-12-01", description: "PIX cliente", amount: 25, direction: "entrada", category: "Vendas" }
];
const ref = new Date(2026, 11, 29);

test("ordena data desc e totaliza o recorte inteiro", () => {
  const cut = filterRecentMovements(records, DEFAULT_RECENT_FILTERS, ref);
  assert.deepEqual(cut.rows.map((r) => r.id), ["2", "1", "4", "3"]);
  assert.equal(cut.incoming, 125);
  assert.equal(cut.outgoing, 50);
  assert.equal(cut.balance, 75);
});

test("período mês atual e últimos 30 dias", () => {
  assert.deepEqual(
    filterRecentMovements(records, { ...DEFAULT_RECENT_FILTERS, period: "mes-atual" }, ref).rows.map((r) => r.id),
    ["2", "1", "4"]
  );
  assert.deepEqual(
    filterRecentMovements(records, { ...DEFAULT_RECENT_FILTERS, period: "ultimos-30" }, ref).rows.map((r) => r.id),
    ["2", "1", "4"]
  );
});

test("direção, categoria e busca sem acento combinam", () => {
  const cut = filterRecentMovements(records, { period: "todos", direction: "saída", category: "Compras", search: "acai" }, ref);
  assert.deepEqual(cut.rows.map((r) => r.id), ["2"]);
  assert.equal(cut.outgoing, 40);
  assert.equal(hasActiveRecentFilters({ period: "todos", direction: "saída", category: "", search: "" }), true);
  assert.equal(hasActiveRecentFilters(DEFAULT_RECENT_FILTERS), false);
});

test("categorias reais ordenadas, vazia vira Não classificado (fonte única)", () => {
  assert.deepEqual(recentCategories(records), ["Compras", "Não classificado", "Vendas"]);
  const cut = filterRecentMovements(records, { ...DEFAULT_RECENT_FILTERS, category: "Não classificado" }, ref);
  assert.deepEqual(cut.rows.map((r) => r.id), ["3"]);
});

test("rodapé reflete exibidas × recorte filtrado, nunca só a fatia de 5", () => {
  assert.equal(recentRangeLabel(5, 668), "1–5 de 668 no recorte");
  assert.equal(recentRangeLabel(5, 5), "1–5 de 5");
  assert.equal(recentRangeLabel(3, 3), "1–3 de 3");
  assert.equal(recentRangeLabel(0, 0), "0 registros");
  const view = readFileSync("app/components/finance/visao-geral-view.tsx", "utf8");
  assert.match(view, /rangeLabel=\{recentRangeLabel\(Math\.min\(5, recentCut\.rows\.length\), recentCut\.rows\.length\)\}/);
  const table = readFileSync("app/components/ui/data-table.tsx", "utf8");
  assert.match(table, /rangeLabel \?\?/);
});
