/**
 * /api/pricing/proposals
 *
 * GET  ?organizationId=            → propostas da organização (fila + histórico)
 * POST { organizationId, omieCode, tableCode?, proposedPriceMinor, reason }
 *      → cria proposta pendente. Preço atual e bases de custo vêm do
 *        registro local no servidor (nunca do cliente); alçada calculada
 *        pela regra única (lib/pricing/price-approval).
 *
 * Nada escreve no Omie e nada muda preço: a decisão fica registrada em
 * price_change_proposals + audit_events; execução é manual no Omie.
 */
import "server-only";
import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAuditEvent } from "@/lib/api/audit";
import { PRODUCTS_SNAPSHOT_LABEL } from "@/lib/omie-products-registry";
import {
  approvalTier,
  serializeProposal,
  validateProposalInput,
  variationPct,
} from "@/lib/pricing/price-approval";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "private, no-store" };

function jsonError(status: number, error: string, detail: string) {
  return NextResponse.json({ error, detail }, { status, headers: noStore });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const organizationId = url.searchParams.get("organizationId") ?? "";
  const guard = await requireOrgContext(
    request, organizationId,
    ["owner", "admin", "operator", "viewer"], "finance"
  );
  if (!guard.ok) return guard.response;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("price_change_proposals")
    .select("*")
    .eq("organization_id", organizationId)
    .order("proposed_at", { ascending: false })
    .limit(100);
  if (error) {
    return jsonError(500, "proposals_read_failed",
      "Não foi possível ler as propostas de preço (a migration de aprovação já foi aplicada?).");
  }
  return NextResponse.json(
    { proposals: (data ?? []).map((row) => serializeProposal(row as Record<string, unknown>)) },
    { headers: noStore }
  );
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const organizationId = String(body?.organizationId ?? "");
  const guard = await requireOrgContext(
    request, organizationId,
    ["owner", "admin", "operator"], "finance"
  );
  if (!guard.ok) return guard.response;

  const omieCode = String(body?.omieCode ?? "").trim();
  const tableCode = body?.tableCode ? String(body.tableCode) : null;
  const proposedPriceMinor = Number(body?.proposedPriceMinor);
  const reason = String(body?.reason ?? "").trim();
  if (!omieCode) return jsonError(400, "invalid_product", "Produto não informado.");

  const admin = createAdminClient();

  // Preço atual + custo: snapshot mais recente do registro local.
  const { data: snapshot } = await admin
    .from("erp_snapshots").select("id")
    .eq("organization_id", organizationId)
    .eq("source_label", PRODUCTS_SNAPSHOT_LABEL)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!snapshot?.id) {
    return jsonError(409, "no_registry",
      "Sem registro local de produtos: sincronize os produtos do Omie antes de propor preço.");
  }
  const { data: product, error: productError } = await admin
    .from("erp_products")
    .select("description, unit_price_minor, cost_cmc_minor, last_purchase_minor")
    .eq("organization_id", organizationId)
    .eq("snapshot_id", snapshot.id)
    .eq("omie_code", omieCode)
    .maybeSingle();
  if (productError) return jsonError(500, "registry_read_failed", "Não foi possível ler o registro local.");
  if (!product) {
    return jsonError(404, "product_not_found",
      `Produto ${omieCode} não está no registro local mais recente.`);
  }

  let currentPriceMinor = Number(product.unit_price_minor);
  let tableName: string | null = null;
  if (tableCode) {
    const { data: tablePrice } = await admin
      .from("erp_product_prices")
      .select("table_name, price_minor")
      .eq("organization_id", organizationId)
      .eq("snapshot_id", snapshot.id)
      .eq("table_code", tableCode)
      .eq("omie_code", omieCode)
      .maybeSingle();
    if (!tablePrice) {
      return jsonError(404, "table_price_not_found",
        `Produto ${omieCode} não tem preço na tabela selecionada no registro local.`);
    }
    currentPriceMinor = Number(tablePrice.price_minor);
    tableName = String(tablePrice.table_name);
  }

  const validation = validateProposalInput({ currentMinor: currentPriceMinor, proposedMinor: proposedPriceMinor, reason });
  if (!validation.ok) return jsonError(400, "invalid_proposal", validation.reason);

  const costs = {
    costCmcMinor: product.cost_cmc_minor == null ? null : Number(product.cost_cmc_minor),
    lastPurchaseMinor: product.last_purchase_minor == null ? null : Number(product.last_purchase_minor),
  };
  const tier = approvalTier(currentPriceMinor, proposedPriceMinor, costs);

  const { data: inserted, error: insertError } = await admin
    .from("price_change_proposals")
    .insert({
      organization_id: organizationId,
      omie_code: omieCode,
      description: String(product.description),
      table_code: tableCode,
      table_name: tableName,
      current_price_minor: currentPriceMinor,
      proposed_price_minor: proposedPriceMinor,
      cost_cmc_minor: costs.costCmcMinor,
      last_purchase_minor: costs.lastPurchaseMinor,
      required_role: tier.requiredRole,
      tier_reasons: tier.reasons,
      reason,
      proposed_by: guard.ctx.userId,
    })
    .select("*")
    .single();
  if (insertError) {
    if (insertError.code === "23505") {
      return jsonError(409, "pending_proposal_exists",
        "Já existe proposta pendente para este produto nesta tabela: decida ou cancele a anterior antes de propor de novo.");
    }
    return jsonError(500, "proposal_create_failed",
      "Não foi possível registrar a proposta (a migration de aprovação já foi aplicada?).");
  }

  await recordAuditEvent({
    organizationId,
    actorId: guard.ctx.userId,
    actorEmail: guard.ctx.userEmail,
    eventType: "pricing.price_proposal_created",
    entityType: "price_change_proposal",
    entityId: String(inserted.id),
    metadata: {
      omieCode, tableCode, tableName,
      currentPriceMinor, proposedPriceMinor,
      variationPct: variationPct(currentPriceMinor, proposedPriceMinor),
      ...costs,
      requiredRole: tier.requiredRole,
      tierReasons: tier.reasons,
      reason,
      omieWrite: false,
    },
  });

  return NextResponse.json(
    { proposal: serializeProposal(inserted as Record<string, unknown>) },
    { status: 201, headers: noStore }
  );
}
