/**
 * GET /api/omie/products?organizationId=&page=1&pageSize=50&q=
 * Produtos Omie do registro local (erp_products), snapshot mais recente,
 * paginado com busca. Somente leitura: nunca chama o Omie (sync é POST
 * /api/omie/sync-titles mode=products). Custo CMC/última compra vem da
 * posição de estoque (mode=products-costs); null = sem custo/sem permissão.
 */
import "server-only";
import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { PRODUCTS_SNAPSHOT_LABEL, parseProductsQuery, productsSearchFilter, totalPagesFor } from "@/lib/omie-products-registry";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const url = new URL(request.url);
  const organizationId = url.searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(request, organizationId, ["owner", "admin", "operator", "viewer"], "finance");
  if (!guard.ok) return guard.response;

  const { page, pageSize, query } = parseProductsQuery(url.searchParams);
  const admin = createAdminClient();
  try {
    const [snapshotResult, snapshotCountResult, registryRowsResult] = await Promise.all([
      admin.from("erp_snapshots").select("id, source_label, record_count, created_at")
        .eq("organization_id", organizationId).eq("source_label", PRODUCTS_SNAPSHOT_LABEL)
        .order("created_at", { ascending: false }).limit(1).maybeSingle(),
      admin.from("erp_snapshots").select("id", { count: "exact", head: true })
        .eq("organization_id", organizationId).eq("source_label", PRODUCTS_SNAPSHOT_LABEL),
      admin.from("erp_products").select("id", { count: "exact", head: true })
        .eq("organization_id", organizationId),
    ]);
    if (snapshotResult.error || snapshotCountResult.error || registryRowsResult.error) throw new Error("products_registry_read_failed");

    let snapshot = snapshotResult.data;
    if (!snapshot && (registryRowsResult.count ?? 0) > 0) {
      // Registro antigo sem snapshot rotulado: deriva do produto mais recente.
      const { data: latest, error } = await admin.from("erp_products")
        .select("snapshot_id, created_at").eq("organization_id", organizationId)
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw new Error("products_registry_read_failed");
      if (latest) snapshot = { id: latest.snapshot_id, source_label: PRODUCTS_SNAPSHOT_LABEL, record_count: 0, created_at: latest.created_at };
    }

    const registry = { totalRows: registryRowsResult.count ?? 0, snapshotCount: snapshotCountResult.count ?? 0 };
    if (!snapshot) {
      return NextResponse.json({ products: [], page: 1, pageSize, total: 0, totalPages: 1, snapshot: null, snapshotTotal: 0, registry, costAvailable: false }, { headers: noStore });
    }

    const filter = productsSearchFilter(query);
    let listQuery = admin.from("erp_products")
      .select("omie_code, description, unit_price_minor, unit, ncm, ean, cost_cmc_minor, last_purchase_minor", { count: "exact" })
      .eq("organization_id", organizationId).eq("snapshot_id", snapshot.id);
    if (filter) listQuery = listQuery.or(filter);
    const from = (page - 1) * pageSize;
    const [listResult, snapshotTotalResult, withCostResult] = await Promise.all([
      listQuery.order("description", { ascending: true }).order("omie_code", { ascending: true }).range(from, from + pageSize - 1),
      admin.from("erp_products").select("id", { count: "exact", head: true })
        .eq("organization_id", organizationId).eq("snapshot_id", snapshot.id),
      admin.from("erp_products").select("id", { count: "exact", head: true })
        .eq("organization_id", organizationId).eq("snapshot_id", snapshot.id).not("cost_cmc_minor", "is", null),
    ]);
    if (listResult.error || snapshotTotalResult.error) throw new Error("products_registry_read_failed");

    const total = listResult.count ?? 0;
    return NextResponse.json({
      products: (listResult.data ?? []).map((row) => ({
        omieCode: row.omie_code, description: row.description,
        unitPriceMinor: Number(row.unit_price_minor ?? 0),
        unit: row.unit, ncm: row.ncm, ean: row.ean,
        costCmcMinor: row.cost_cmc_minor == null ? null : Number(row.cost_cmc_minor),
        lastPurchaseMinor: row.last_purchase_minor == null ? null : Number(row.last_purchase_minor),
        hasCost: row.cost_cmc_minor != null || row.last_purchase_minor != null,
      })),
      page, pageSize, total, totalPages: totalPagesFor(total, pageSize),
      snapshot: { id: snapshot.id, sourceLabel: snapshot.source_label, recordCount: snapshot.record_count, createdAt: snapshot.created_at },
      snapshotTotal: snapshotTotalResult.count ?? 0,
      registry, costAvailable: (withCostResult.count ?? 0) > 0, withCost: withCostResult.count ?? 0,
    }, { headers: noStore });
  } catch (error) {
    console.error(JSON.stringify({ event: "rsbuild_omie_products_read_failed", organizationId, err: String(error) }));
    return NextResponse.json({ error: "products_unavailable", detail: "Não foi possível ler os produtos do registro local." }, { status: 502, headers: noStore });
  }
}
