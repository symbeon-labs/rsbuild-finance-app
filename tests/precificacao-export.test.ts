import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  applyPricingExportFilters, buildPricingExportRows, pricingExportCsv, pricingExportFilename,
  pricingMarginPercent, pricingSignal, type PricingExportProduct,
} from "../lib/precificacao-export";

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), "utf8");

const product = (over: Partial<PricingExportProduct>): PricingExportProduct => ({
  omieCode: "CHOC009", description: "20GR CHOCOLATE 70% CACAU", unitPriceMinor: 760, tablePriceMinor: null,
  unit: "UN", ncm: "1806.32.10", ean: "07898303864107", familyName: "Chocolates / Coberturas",
  costCmcMinor: 500, lastPurchaseMinor: 480, ...over,
});
const base: PricingExportProduct[] = [
  product({}),
  product({ omieCode: "IMBO10", description: "56000 COND PT INV FR GREE", unitPriceMinor: 554030, familyName: "IMOBILIZADO", costCmcMinor: null, lastPurchaseMinor: null }),
  product({ omieCode: "ACAI01", description: "AÇAÍ 10KG; CAIXA \"ESPECIAL\"", unitPriceMinor: 12000, tablePriceMinor: 11000, familyName: null, costCmcMinor: 11500, lastPurchaseMinor: null }),
];

test("exportação: sem filtro exporta a base inteira do snapshot", () => {
  assert.equal(applyPricingExportFilters(base, { query: "", family: "", priceTable: "" }).length, 3);
});

test("exportação: recorte por família, busca e tabela de preço", () => {
  assert.deepEqual(
    applyPricingExportFilters(base, { query: "", family: "IMOBILIZADO", priceTable: "" }).map((p) => p.omieCode),
    ["IMBO10"],
  );
  assert.deepEqual(
    applyPricingExportFilters(base, { query: "", family: "__sem_familia__", priceTable: "" }).map((p) => p.omieCode),
    ["ACAI01"],
  );
  assert.deepEqual(
    applyPricingExportFilters(base, { query: "chocolate", family: "", priceTable: "" }).map((p) => p.omieCode),
    ["CHOC009"],
  );
  // Com tabela selecionada, só quem tem preço nela entra no recorte.
  assert.deepEqual(
    applyPricingExportFilters(base, { query: "", family: "", priceTable: "VAREJO" }).map((p) => p.omieCode),
    ["ACAI01"],
  );
});

test("exportação: linhas com campos reais, custo ausente vazio e margem nunca inventada", () => {
  const rows = buildPricingExportRows(base, "Preço de cadastro");
  assert.equal(rows[0][0], "Código");
  assert.equal(rows[0].length, 12);
  // Dinheiro em reais como número; EAN texto preserva zero à esquerda.
  assert.equal(rows[1][7], 7.6);
  assert.equal(rows[1][5], "07898303864107");
  assert.equal(rows[1][10], 34.2);
  assert.equal(rows[1][11], "ok");
  // Sem custo: custo/margem vazios, sinal nomeado.
  assert.equal(rows[2][8], null);
  assert.equal(rows[2][10], null);
  assert.equal(rows[2][11], "sem custo");
  // Preço da tabela manda sobre o de cadastro; abaixo do custo sinalizado.
  const tableRows = buildPricingExportRows([base[2]], "VAREJO");
  assert.equal(tableRows[1][6], "VAREJO");
  assert.equal(tableRows[1][7], 110);
  assert.equal(tableRows[1][11], "abaixo do custo");
  assert.equal(pricingMarginPercent(1000, null), null);
  assert.equal(pricingMarginPercent(0, 500), null);
  assert.equal(pricingSignal(1000, 900), "margem baixa");
});

test("exportação: CSV Excel brasileiro com BOM, ;, decimais pt-BR e escape", () => {
  const csv = pricingExportCsv(buildPricingExportRows(base, "Preço de cadastro"));
  assert.ok(csv.startsWith("\uFEFFCódigo;Descrição;"));
  assert.match(csv, /7,60/);
  assert.match(csv, /5\.540,30/);
  assert.match(csv, /34,2/);
  // Descrição com ; e aspas vai entre aspas com aspas duplicadas.
  assert.match(csv, /"AÇAÍ 10KG; CAIXA ""ESPECIAL"""/);
  // Custo ausente é célula vazia, não zero inventado.
  const imbo = csv.split("\r\n").find((line) => line.startsWith("IMBO10")) ?? "";
  assert.match(imbo, /;;/);
  assert.doesNotMatch(imbo, /0,00/);
});

test("exportação: nome do arquivo com workspace, filtro e data do snapshot", () => {
  assert.equal(
    pricingExportFilename({ workspaceName: "Mundo do Sabor Alimentos", snapshotDate: "2026-12-23T11:11:00Z", format: "xlsx" }),
    "precificacao_mundo-do-sabor-alimentos_2026-12-23.xlsx",
  );
  assert.equal(
    pricingExportFilename({ workspaceName: "Mundo do Sabor Alimentos", priceTableName: "VAREJO", family: "Chocolates / Coberturas", snapshotDate: "2026-12-23T11:11:00Z", format: "csv" }),
    "precificacao_mundo-do-sabor-alimentos_varejo_chocolates-coberturas_2026-12-23.csv",
  );
  assert.match(
    pricingExportFilename({ workspaceName: "QA", family: "__sem_familia__", snapshotDate: "2026-12-23", format: "xlsx" }),
    /sem-familia/,
  );
});

test("rota de exportação: mesmo guard da tela, registro local, zero Omie, teto honesto", () => {
  const route = read("app/api/omie/products/export/route.ts");
  assert.match(route, /requireOrgContext\(request, organizationId, \["owner", "admin", "operator", "viewer"\], "finance"\)/);
  assert.match(route, /applyPricingExportFilters/);
  assert.match(route, /X-Export-Rows/);
  assert.match(route, /EXPORT_MAX_ROWS/);
  assert.match(route, /await import\("xlsx"\)/);
  assert.doesNotMatch(route, /fetchOmie|sync-titles/);
  // Isolamento: toda leitura presa ao workspace pedido.
  assert.ok((route.match(/eq\("organization_id", organizationId\)/g) ?? []).length >= 4);
});

test("PrecificacaoView: botões Exportar XLSX/CSV com o recorte atual dos filtros", () => {
  const view = read("app/components/finance/precificacao-view.tsx");
  assert.match(view, /Exportar XLSX/);
  assert.match(view, /Exportar CSV/);
  assert.match(view, /\/api\/omie\/products\/export\?/);
  assert.match(view, /params\.set\("priceTable", priceTable\)/);
  assert.match(view, /params\.set\("family", family\)/);
  assert.match(view, /X-Export-Rows/);
});
