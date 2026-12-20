import "server-only";
import { NextResponse } from "next/server";
import type { OrgContext } from "./org-guard";
import { isOmieApiSyncEnabledForSlug } from "../workspace-module-access";

/**
 * Gate de homologação Omie no servidor: QA/sandbox e tenants operacionais
 * promovidos após homologação no QA. Sem isso, a trava existia só na tela
 * e a API direta furava o modelo homologar → promover.
 */
export async function requireOmieGate(ctx: OrgContext, organizationId: string) {
  const { data: org, error } = await ctx.supabase
    .from("organizations")
    .select("slug")
    .eq("id", organizationId)
    .maybeSingle();
  if (error || !org) {
    return NextResponse.json(
      { error: "organization_unavailable", detail: "Não foi possível confirmar a organização." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (!isOmieApiSyncEnabledForSlug(org.slug)) {
    return NextResponse.json(
      {
        error: "omie_not_homologated",
        detail: "Integração Omie ainda não homologada para este ambiente. Homologue no QA e promova antes de usar no operacional.",
      },
      { status: 403, headers: { "Cache-Control": "no-store" } }
    );
  }
  return null;
}
