/**
 * Portas laterais (lote 2 auditoria 2026-12-28): título só nasce do Omie
 * em workspace Omie; movimento ERP idem. Importação manual só existe fora
 * de workspace Omie (migração/outro ERP) e sempre com origem fixa do
 * servidor — o cliente nunca declara `source_system`/`source_label`.
 */
import { isOmieApiSyncEnabledForSlug } from "./workspace-module-access";

export const MANUAL_SOURCE_SYSTEM = "manual_import";
export const MANUAL_ERP_SOURCE_LABEL = "manual_import";

/** Workspace Omie: slug homologado/promovido OU credencial Omie configurada. */
export function isOmieWorkspace(input: {
  slug?: string | null;
  hasOmieCredentials?: boolean;
}): boolean {
  return isOmieApiSyncEnabledForSlug(input.slug) || input.hasOmieCredentials === true;
}

/** Referência do cliente nunca vira referência Omie: namespace manual. */
export function manualSourceReference(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().slice(0, 140);
  return trimmed ? `${MANUAL_SOURCE_SYSTEM}:${trimmed}` : null;
}

type GateClient = {
  from: (table: string) => any;
};

/**
 * Confirma no servidor se o workspace é Omie. Fail-closed: sem conseguir
 * confirmar organização/credencial, a importação manual não abre.
 */
export async function checkManualImportGate(
  admin: GateClient,
  organizationId: string
): Promise<{ omieWorkspace: boolean; unavailable: boolean }> {
  const [{ data: org, error: orgError }, { data: credential, error: credentialError }] =
    await Promise.all([
      admin.from("organizations").select("slug").eq("id", organizationId).maybeSingle(),
      admin
        .from("organization_erp_credentials")
        .select("organization_id")
        .eq("organization_id", organizationId)
        .eq("provider", "omie")
        .maybeSingle(),
    ]);
  if (orgError || !org || credentialError) {
    return { omieWorkspace: true, unavailable: true };
  }
  return {
    omieWorkspace: isOmieWorkspace({
      slug: org.slug,
      hasOmieCredentials: Boolean(credential),
    }),
    unavailable: false,
  };
}
