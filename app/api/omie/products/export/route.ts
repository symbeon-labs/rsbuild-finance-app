/**
 * GET /api/omie/products/export?organizationId=&q=&family=&priceTable=&format=xlsx|csv
 * Exporta o recorte atual da Precificação (tabela + família + busca) do
 * snapshot mais recente do registro local, todas as linhas filtradas —
 * não só a página visível. Mesmo guard da tela (finance, viewer+),
 * zero chamada ao Omie, nenhum dado de outro workspace.
 */
import "server-only";
import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { PRODUCTS_SNAPSHOT_LABEL, parseProductsQuery } from "@/lib/omie-products-registry";
import {
  applyPricingExportFilters, buildPricingExportRows, pricingExportCsv, pricingExportFilename,
  type PricingExportProduct,
} from "@/lib/precificacao-export";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store" };
// Teto honesto: acima disso a exportação recusa nomeando o limite,
// nunca entrega arquivo cortado em silêncio.
const EXPORT_MAX_ROWS = 50_000;

export async function GET(request: Request) {
  const url = new URL(request.url);
  const organizationId = url.searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin", "operator", "viewer"], "finance");
  if (!guard.ok) return guard.response;

  const { query, family, priceTable } = parseProductsQuery(url.searchParams);
  const format = url.searchParams.get("format") === "csv" ? "csv" : "xlsx";
  const admin = createAdminClient();
  try {
    const [snapshotResult, orgResult] = await Promise.all([
      admin.from("erp_snapshots").select("id, record_count, created_at")
        .eq("organization_id", organizationId).eq("source_label", PRODUCTS_SNAPSHOT_LABEL)
        .order("created_at", { ascending: false }).limit(1).maybeSingle(),
      admin.from("organizations").select("name, slug").eq("id", organizationId).maybeSingle(),
    ]);
    if (snapshotResult.error) throw new Error("products_registry_read_failed");
    let snapshot = snapshotResult.data;
    if (!snapshot) {
      const { data: latest, error } = await admin.from("erp_products")
        .select("snapshot_id, created_at").eq("organization_id", organizationId)
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw new Error("products_registry_read_failed");
      if (latest) snapshot = { id: latest.snapshot_id, record_count: 0, created_at: latest.created_at };
    }
    if (!snapshot) {
      return NextResponse.json(
        { error: "products_empty", detail: "Nenhum produto no registro local para exportar. Sincronize os produtos do Omie primeiro." },
        { status: 404, headers: noStore },
      );
    }

    const tablePriceByCode = new Map<string, number>();
    let priceTableName = "Preço de cadastro";
    if (priceTable) {
      for (let from = 0; ; from += 1000) {
        const { data, error } = await admin.from("erp_product_prices")
          .select("table_name, omie_code, price_minor")
          .eq("organization_id", organizationId).eq("snapshot_id", snapshot.id).eq("table_code", priceTable)
          .range(from, from + 999);
        if (error) throw new Error("products_registry_read_failed");
        for (const row of data ?? []) {
          tablePriceByCode.set(row.omie_code, Number(row.price_minor));
          priceTableName = row.table_name;
        }
        if (!data || data.length < 1000) break;
      }
    }

    const products: PricingExportProduct[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await admin.from("erp_products")
        .select("omie_code, description, unit_price_minor, unit, ncm, ean, family_name, cost_cmc_minor, last_purchase_minor")
        .eq("organization_id", organizationId).eq("snapshot_id", snapshot.id)
        .order("description", { ascending: true }).order("omie_code", { ascending: true })
        .range(from, from + 999);
      if (error) throw new Error("products_registry_read_failed");
      for (const row of data ?? []) {
        products.push({
          omieCode: row.omie_code, description: row.description,
          unitPriceMinor: Number(row.unit_price_minor ?? 0),
          tablePriceMinor: priceTable ? (tablePriceByCode.get(row.omie_code) ?? null) : null,
          unit: row.unit, ncm: row.ncm, ean: row.ean, familyName: row.family_name,
          costCmcMinor: row.cost_cmc_minor == null ? null : Number(row.cost_cmc_minor),
          lastPurchaseMinor: row.last_purchase_minor == null ? null : Number(row.last_purchase_minor),
        });
      }
      if (!data || data.length < 1000) break;
      if (products.length > EXPORT_MAX_ROWS) {
        return NextResponse.json(
          { error: "export_too_large", detail: `Recorte acima do teto de exportação (${EXPORT_MAX_ROWS.toLocaleString("pt-BR")} linhas). Filtre por família ou busca e exporte em partes.` },
          { status: 413, headers: noStore },
        );
      }
    }

    const filtered = applyPricingExportFilters(products, { query, family, priceTable });
    const rows = buildPricingExportRows(filtered, priceTableName);
    const workspaceName = orgResult.data?.name || orgResult.data?.slug || "workspace";
    const filename = pricingExportFilename({
      workspaceName,
      priceTableName: priceTable ? priceTableName : undefined,
      family: family || undefined,
      snapshotDate: snapshot.created_at,
      format,
    });
    const headers = {
      ...noStore,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Export-Rows": String(filtered.length),
    };

    if (format === "csv") {
      return new Response(pricingExportCsv(rows), {
        status: 200,
        headers: { ...headers, "Content-Type": "text/csv; charset=utf-8" },
      });
    }
    const XLSX = await import("xlsx");
    const sheet = XLSX.utils.aoa_to_sheet(rows);
    sheet["!cols"] = [14, 52, 24, 9, 12, 16, 20, 13, 14, 16, 10, 16].map((wch) => ({ wch }));
    sheet["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(0, rows.length - 1), c: 11 } }) };
    for (let r = 1; r < rows.length; r++) {
      for (const c of [7, 8, 9]) {
        const cell = sheet[XLSX.utils.encode_cell({ r, c })];
        if (cell && typeof cell.v === "number") cell.z = '#,##0.00';
      }
      const margin = sheet[XLSX.utils.encode_cell({ r, c: 10 })];
      if (margin && typeof margin.v === "number") margin.z = '0.0"%"';
    }
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, "Precificação");
    const file = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as Uint8Array;
    return new Response(new Uint8Array(file), {
      status: 200,
      headers: { ...headers, "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
    });
  } catch (error) {
    console.error(JSON.stringify({ event: "rsbuild_omie_products_export_failed", organizationId, err: String(error) }));
    return NextResponse.json(
      { error: "products_export_unavailable", detail: "Não foi possível exportar os produtos do registro local." },
      { status: 502, headers: noStore },
    );
  }
}
