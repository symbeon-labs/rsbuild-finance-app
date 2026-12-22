import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { PRODUCTS_NO_FAMILY, escapeIlikeTerm, parseProductsQuery, productsSearchFilter, summarizePriceTables, summarizeProductFamilies, totalPagesFor } from "../lib/omie-products-registry";

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), "utf8");

test("produtos: paginação 50/página com teto e busca saneada", () => {
  assert.deepEqual(parseProductsQuery(new URLSearchParams("")), { page: 1, pageSize: 50, query: "", family: "", priceTable: "" });
  assert.deepEqual(parseProductsQuery(new URLSearchParams("page=-3&pageSize=9999&q= açaí &family=Açaí")), { page: 1, pageSize: 100, query: "açaí", family: "Açaí", priceTable: "" });
  assert.equal(totalPagesFor(2120, 50), 43);
  assert.equal(totalPagesFor(0, 50), 1);
  assert.equal(escapeIlikeTerm("100%_x,(y)"), "100\\%\\_x  y");
  assert.match(productsSearchFilter("açaí") ?? "", /description\.ilike\.%açaí%.*omie_code\.ilike/);
  assert.equal(productsSearchFilter("  "), null);
});

test("rota GET produtos: guard finance, latest snapshot, count, sem custo sinalizado", () => {
  const route = read("app/api/omie/products/route.ts");
  assert.match(route, /requireOrgContext\(request, organizationId, \["owner", "admin", "operator", "viewer"\], "finance"\)/);
  assert.match(route, /from\("erp_snapshots"\)[\s\S]*PRODUCTS_SNAPSHOT_LABEL[\s\S]*order\("created_at", \{ ascending: false \}\)\.limit\(1\)/);
  assert.match(route, /count: "exact"/);
  assert.match(route, /costAvailable: false/);
  assert.match(route, /cost_cmc_minor/);
  assert.match(route, /withCost/);
  assert.match(route, /const registry = \{ totalRows:/);
  assert.doesNotMatch(route, /fetchOmie/);
});

test("PrecificacaoView: tabela 50/página, busca, estados honestos, recarrega após sync", () => {
  const view = read("app/components/finance/precificacao-view.tsx");
  assert.match(view, /\/api\/omie\/products\?/);
  assert.match(view, /pageSize: "50"/);
  assert.match(view, /Nenhum produto no registro local desta organização \(0\)/);
  assert.match(view, /Snapshot parcial/);
  assert.match(view, /Custo CMC/);
  assert.match(view, /sem custo/);
  assert.match(view, /setPage\(1\); await load\(1, debouncedQuery, family, priceTable\)/);
  assert.match(view, /Anterior/); assert.match(view, /Próxima/);
});

test("performance: branding webp leve, sem PNG pesado referenciado nem no repo", () => {
  for (const f of ["app/api/organization-branding/route.ts", "app/components/shell/sidebar.tsx", "app/types/workspace.ts"]) {
    assert.doesNotMatch(read(f), /branding\/qa\/.*\.png/, f);
    assert.match(read(f), /brand-assets\/(hub-acai|mundo-sabor)-banner\.webp/, f);
  }
  assert.equal(existsSync(join(root, "public/branding/qa/mundo_do_sabor.png")), false);
  assert.ok(statSync(join(root, "public/brand-assets/mundo-sabor-banner.webp")).size < 10_000);
  assert.ok(statSync(join(root, "public/brand-assets/hub-acai-banner.webp")).size < 10_000);
});

test("performance: xlsx só via dynamic import (exportar/importar), nunca estático", () => {
  for (const f of ["lib/export.ts", "lib/erp-export.ts", "lib/reconciliation.ts"]) {
    assert.doesNotMatch(read(f), /from "xlsx"/, f);
  }
  assert.match(read("lib/export.ts"), /await import\("xlsx"\)/);
  assert.match(read("lib/reconciliation.ts"), /await import\("xlsx"\)/);
});

test("performance: polling Rubi e animações pausam oculto/fora de tela; cache de assets", () => {
  const pet = read("app/components/ai/ai-pet-button.tsx");
  assert.match(pet, /if \(!document\.hidden\) loadNotifications\(\)/);
  assert.match(pet, /visibilitychange/);
  assert.match(read("app/institucional/hero-ambient.tsx"), /IntersectionObserver/);
  assert.match(read("app/institucional/hero-ambient.tsx"), /visibilitychange/);
  assert.match(read("app/components/ai/rubi-command-center.tsx"), /if \(!visible \|\| document\.hidden \|\| window\.innerWidth <= 760\) \{ running = false; return; \}/);
  const config = read("next.config.ts");
  assert.match(config, /brand-assets\|brand\|icons\|templates/);
  assert.match(config, /public, max-age=86400, stale-while-revalidate=604800/);
  assert.match(config, /sw\.js[\s\S]*no-cache, no-store/);
});

test("famílias: agrupamento com contagem, sem família separado, filtro na rota e na tela", () => {
  const s = summarizeProductFamilies([
    { family_name: "Açaí", family_code: "12" }, { family_name: "Açaí", family_code: "12" },
    { family_name: "Chocolate", family_code: "7" }, { family_name: null, family_code: null },
  ]);
  assert.deepEqual(s.families, [{ name: "Açaí", code: "12", count: 2 }, { name: "Chocolate", code: "7", count: 1 }]);
  assert.equal(s.withFamily, 3); assert.equal(s.withoutFamily, 1);
  assert.match(productsSearchFilter("açaí") ?? "", /family_name\.ilike/);
  const route = read("app/api/omie/products/route.ts");
  assert.match(route, /PRODUCTS_NO_FAMILY/); assert.match(route, /summarizeProductFamilies/);
  assert.match(route, /eq\("family_name", family\)/);
  const view = read("app/components/finance/precificacao-view.tsx");
  assert.match(view, /Filtrar por família/); assert.match(view, /Todas as famílias/);
  assert.match(view, /params\.set\("family", familyFilter\)/);
  assert.match(read("supabase/migrations/20261228000000_erp_products_family.sql"), /family_name text/);
});

test("tabelas de preço: agrupamento Varejo/Atacado, filtro combinado e margem da tabela", () => {
  const tables = summarizePriceTables([
    { table_code: "2", table_name: "Atacado", table_active: true },
    { table_code: "1", table_name: "Varejo", table_active: true },
    { table_code: "1", table_name: "Varejo", table_active: true },
  ]);
  assert.deepEqual(tables, [
    { code: "2", name: "Atacado", active: true, count: 1 },
    { code: "1", name: "Varejo", active: true, count: 2 },
  ]);
  assert.equal(parseProductsQuery(new URLSearchParams("priceTable=2")).priceTable, "2");
  const route = read("app/api/omie/products/route.ts");
  assert.match(route, /erp_product_prices/); assert.match(route, /summarizePriceTables/);
  assert.match(route, /tablePriceMinor/);
  const view = read("app/components/finance/precificacao-view.tsx");
  assert.match(view, /Filtrar por tabela de preço/); assert.match(view, /Preço de cadastro/);
  assert.match(view, /params\.set\("priceTable", priceTableFilter\)/);
  assert.match(view, /effectivePrice = p\.tablePriceMinor \?\? p\.unitPriceMinor/);
  assert.match(view, /mode: "products-prices"/);
  const policy = read("lib/omie/read-only-policy.ts");
  assert.match(policy, /produtos\/tabelaprecos", call: "ListarTabelasPreco"/);
  assert.match(policy, /produtos\/tabelaprecos", call: "ListarTabelaItens"/);
  assert.doesNotMatch(policy, /AlterarPrecoItem|IncluirTabelaPreco/);
  assert.match(read("supabase/migrations/20261229000000_erp_product_prices.sql"), /create table public\.erp_product_prices/);
});
