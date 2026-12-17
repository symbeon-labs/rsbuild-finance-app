/**
 * RSBUILD OS · ERP Credentials Store (server-only)
 *
 * Credentials are isolated by organization. Stored secrets use a tenant-specific
 * DEK; only the infrastructure KEK can unwrap that DEK.
 */
import { createAdminClient } from "@/lib/supabase/admin";
import { maskKey } from "@/lib/erp-credentials";
import { decryptOrganizationSecret } from "@/lib/erp-tenant-keyring";
import type { OmieCredentials } from "@/lib/omie-client";
import { resolveOrgScopedOmieCredentialsFromEnv } from "@/lib/erp-credentials-env";

export interface OrgOmieIntegrationSummary {
  provider: "omie";
  configured: boolean;
  source: "database" | "env" | "none";
  status: "configured" | "verified" | "error" | "disabled" | "not_configured";
  appKeyHint: string | null;
  lastVerifiedAt: string | null;
  lastError: string | null;
  updatedAt: string | null;
}

export async function resolveStoredOrgOmieCredentials(organizationId: string): Promise<OmieCredentials | null> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("organization_erp_credentials")
    .select("app_key, app_secret_encrypted, status")
    .eq("organization_id", organizationId)
    .eq("provider", "omie")
    .maybeSingle();

  if (error) {
    console.error(JSON.stringify({ event: "rsbuild_erp_credentials_lookup_failed", organizationId, code: error.code }));
    throw new Error("Não foi possível acessar o cofre de integrações desta organização.");
  }
  if (!data || !["configured", "verified"].includes(data.status)) return null;

  try {
    return {
      appKey: data.app_key,
      appSecret: await decryptOrganizationSecret(data.app_secret_encrypted, organizationId),
    };
  } catch {
    console.error(JSON.stringify({ event: "rsbuild_erp_credentials_decryption_failed", organizationId }));
    throw new Error("As credenciais desta organização não puderam ser descriptografadas.");
  }
}

/** Só o status, sem descriptografar. Lança se a leitura falhar. */
export async function hasActiveStoredOmieCredentials(organizationId: string): Promise<boolean> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("organization_erp_credentials")
    .select("status")
    .eq("organization_id", organizationId)
    .eq("provider", "omie")
    .maybeSingle();
  if (error) throw new Error("omie_credentials_status_lookup_failed");
  return data?.status === "configured" || data?.status === "verified";
}

/** Compatibilidade legada: aceita apenas variáveis explicitamente vinculadas ao UUID do tenant. */
export function resolveEnvOmieCredentials(organizationId: string): OmieCredentials | null {
  return resolveOrgScopedOmieCredentialsFromEnv(organizationId, process.env);
}

/** Cofre da organização e, só se faltar, a variável daquele UUID. Sem chave global. */
export async function resolveOrgOmieCredentials(organizationId: string): Promise<OmieCredentials | null> {
  try {
    const stored = await resolveStoredOrgOmieCredentials(organizationId);
    if (stored) return stored;
  } catch (err) {
    console.error(JSON.stringify({
      event: "rsbuild_erp_credentials_resolve_failed",
      organizationId,
      error: err instanceof Error ? err.message : "unknown",
    }));
    // Never silently replace a broken database credential with another source.
    throw new Error("Credenciais armazenadas desta organização estão indisponíveis.");
  }
  return resolveEnvOmieCredentials(organizationId);
}

export async function getOrgOmieSummary(organizationId: string): Promise<OrgOmieIntegrationSummary> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("organization_erp_credentials")
      .select("app_key_hint, status, last_verified_at, last_error, updated_at")
      .eq("organization_id", organizationId)
      .eq("provider", "omie")
      .maybeSingle();

    if (!error && data) {
      return {
        provider: "omie",
        configured: data.status !== "disabled",
        source: "database",
        status: data.status,
        appKeyHint: data.app_key_hint,
        lastVerifiedAt: data.last_verified_at,
        lastError: data.last_error,
        updatedAt: data.updated_at,
      };
    }
  } catch (err) {
    console.error(JSON.stringify({ event: "rsbuild_erp_summary_read_failed", organizationId, err: String(err) }));
  }

  const envCreds = resolveEnvOmieCredentials(organizationId);
  if (envCreds) {
    return {
      provider: "omie",
      configured: true,
      source: "env",
      status: "configured",
      appKeyHint: maskKey(envCreds.appKey),
      lastVerifiedAt: null,
      lastError: null,
      updatedAt: null,
    };
  }

  return {
    provider: "omie",
    configured: false,
    source: "none",
    status: "not_configured",
    appKeyHint: null,
    lastVerifiedAt: null,
    lastError: null,
    updatedAt: null,
  };
}
