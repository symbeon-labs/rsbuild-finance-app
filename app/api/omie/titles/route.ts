/**
 * GET /api/omie/titles?organizationId=&status=ABERTO&dDtVencIni=DD/MM/AAAA&dDtVencFim=DD/MM/AAAA
 *
 * Consulta títulos a receber diretamente na API Omie (Financas.ContaReceber.ListarContasReceber).
 * As credenciais são resolvidas server-side a partir das variáveis de ambiente da organização.
 *
 * Requer: role operator|admin|owner + módulo reconciliation ativo.
 * Nunca expõe app_key/app_secret ao cliente.
 */
import { NextResponse } from "next/server";
import { requireOrgContext } from "@/lib/api/org-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveOrgOmieCredentials } from "@/lib/erp-credentials-store";
import {
  listAllReceivableTitles,
  OmieClientError,
  OmieListTitlesParams,
} from "@/lib/omie-client";
import { isOmieApiSyncEnabledForSlug } from "@/lib/workspace-module-access";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const organizationId = url.searchParams.get("organizationId") ?? "";

  const guard = await requireOrgContext(request, organizationId, ["owner", "admin", "operator"], "reconciliation");
  if (!guard.ok) return guard.response;

  const admin = createAdminClient();
  const { data: org } = await admin
    .from("organizations")
    .select("slug")
    .eq("id", organizationId)
    .maybeSingle();

  if (!isOmieApiSyncEnabledForSlug(org?.slug)) {
    return NextResponse.json(
      {
        error: "omie_api_sync_in_development",
        detail: "Sincronização direta via API do Omie em desenvolvimento até validação no ambiente QA.",
      },
      { status: 403 }
    );
  }

  const credentials = await resolveOrgOmieCredentials(organizationId);
  if (!credentials) {
    return NextResponse.json(
      {
        error: "omie_credentials_not_configured",
        detail: "As credenciais Omie não estão configuradas para esta organização. Acesse Governança & Identidade > Integrações ERP para configurar.",
      },
      { status: 503 }
    );
  }

  const params: OmieListTitlesParams = {
    cStatus: (url.searchParams.get("status") as "ABERTO" | "RECEBIDO" | "CANCELADO") ?? "ABERTO",
  };
  if (url.searchParams.has("dDtVencIni")) params.dDtVencIni = url.searchParams.get("dDtVencIni")!;
  if (url.searchParams.has("dDtVencFim")) params.dDtVencFim = url.searchParams.get("dDtVencFim")!;

  try {
    const titles = await listAllReceivableTitles(credentials, params);
    return NextResponse.json(
      { titles, count: titles.length },
      { status: 200, headers: { "Cache-Control": "private, max-age=60" } }
    );
  } catch (err) {
    if (err instanceof OmieClientError) {
      const statusCode = err.code.startsWith("HTTP_") ? parseInt(err.code.slice(5)) : 502;
      return NextResponse.json(
        { error: "omie_api_error", detail: err.message, code: err.code },
        { status: statusCode >= 400 && statusCode < 600 ? statusCode : 502 }
      );
    }
    console.error(JSON.stringify({ event: "rsbuild_omie_titles_failed", organizationId, err: String(err) }));
    return NextResponse.json({ error: "omie_titles_unavailable" }, { status: 502 });
  }
}
