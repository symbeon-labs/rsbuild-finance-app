/**
 * RSBUILD OS · ERP Credentials Store (server-only)
 *
 * Credenciais Omie são resolvidas por organização no cofre interno.
 * A resolução estrita nunca recorre a variáveis globais: falha fechada para
 * impedir que um tenant herde silenciosamente a conta Omie de outro.
 */
import { createAdminClient } from "@/lib/supabase/admin";
import { decryptSecret, maskKey } from "@/lib/erp-credentials";
import type { OmieCredentials } from "@/lib/omie-client";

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

/**
 * Resolve exclusivamente a credencial persistida para o tenant informado.
 * Não usa OMIE_APP_KEY global nem variáveis com sufixo de organização.
 */
export async function resolveStoredOrgOmieCredentials(organizationId: string): Promise<OmieCredentials | null> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("organization_erp_credentials")
    .select("app_key, app_secret_encrypted, status")
    .eq("organization_id", organizationId)
    .eq("provider", "omie")
    .maybeSingle();

  if (error) {
    console.error(JSON.stringify({
      event: "rsbuild_erp_credentials_lookup_failed",
      organizationId,
      code: error.code,
    }));
    throw new Error("Não foi possível acessar o cofre de integrações desta organização.");
  }

  if (!data || !["configured", "verified"].includes(data.status)) return null;

  try {
    return {
      appKey: data.app_key,
      appSecret: decryptSecret(data.app_secret_encrypted),
    };
  } catch {
    console.error(JSON.stringify({
      event: "rsbuild_erp_credentials_decryption_failed",
      organizationId,
    }));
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

/**
 * Compatibilidade legada para conectores que ainda usam configuração por env.
 * Não usar em rotas multi-tenant novas; prefira resolveStoredOrgOmieCredentials.
 */
export function resolveEnvOmieCredentials(organizationId: string): OmieCredentials | null {
  const orgSuffix = organizationId.toUpperCase().replace(/-/g, "_");
  const appKey = process.env[`OMIE_APP_KEY_${orgSuffix}`] ?? process.env["OMIE_APP_KEY"];
  const appSecret = process.env[`OMIE_APP_SECRET_${orgSuffix}`] ?? process.env["OMIE_APP_SECRET"];
  if (!appKey || !appSecret) return null;
  return { appKey, appSecret };
}

/** Compatibilidade legada: banco primeiro, env como fallback. */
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
