/**
 * RSBUILD OS · Agent API Credentials Store (server-only)
 *
 * A chave do modelo da Rubi é configurada no painel de governança do
 * workspace RSBUILD e guardada no cofre da organização cliente. O workspace
 * do cliente nunca vê provedor, modelo ou chave — só conversa com a Rubi.
 */
import { createAdminClient } from "@/lib/supabase/admin";
import { maskKey } from "@/lib/erp-credentials";
import { decryptOrganizationSecret, encryptOrganizationSecret } from "@/lib/erp-tenant-keyring";
import type { FreeProviderId, ProviderSpec } from "@/lib/rubi-execution/providers";
import { JEV_AGENT_SLUG } from "@/lib/rubi-execution/jev-decisor";

/** Jev é decisor, não LLM de conversa: credencial própria, slug próprio. */
export type AgentProviderId = FreeProviderId | "jev";

export interface AgentApiCredentialSummary {
  organizationId: string;
  agentSlug: string;
  provider: AgentProviderId;
  model: string;
  status: "configured" | "verified" | "error" | "disabled";
  apiKeyHint: string;
  lastVerifiedAt: string | null;
  lastError: string | null;
  updatedAt: string | null;
}

const SUPPORTS_TOOLS: Record<FreeProviderId, boolean> = {
  groq: true,
  gemini: true,
  openrouter: false
};

/**
 * Resolve o provedor da organização SOMENTE pelo cofre dela (lote 5):
 * sem credencial verificada do tenant, null — nunca chave global de env,
 * que faria um tenant usar a chave de outro. Fail-closed. */
export async function resolveOrgAgentProvider(
  organizationId: string,
  agentSlug = "rubi"
): Promise<ProviderSpec | null> {
  if (!organizationId) return null;
  try {
      const admin = createAdminClient();
      const { data, error } = await admin
        .from("organization_agent_api_credentials")
        .select("provider, model, api_key_encrypted, status")
        .eq("organization_id", organizationId)
        .eq("agent_slug", agentSlug)
        .maybeSingle();
      if (error) throw new Error(error.code);
      if (data && data.status === "verified" && data.provider !== "jev") {
        const provider = data.provider as FreeProviderId;
        return {
          provider,
          apiKey: await decryptOrganizationSecret(data.api_key_encrypted, organizationId),
          model: data.model,
          supportsTools: SUPPORTS_TOOLS[provider]
        };
      }
      if (data) return null;
    } catch (err) {
      console.error(JSON.stringify({
        event: "rsbuild_agent_api_credentials_resolve_failed",
        organizationId,
        error: err instanceof Error ? err.message : "unknown"
      }));
      return null;
  }
  return null;
}

export async function listAgentApiCredentialSummaries(): Promise<AgentApiCredentialSummary[]> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("organization_agent_api_credentials")
    .select("organization_id, agent_slug, provider, model, status, api_key_hint, last_verified_at, last_error, updated_at")
    .order("updated_at", { ascending: false });
  if (error) throw new Error("agent_api_credentials_unavailable");
  return (data ?? []).map((row) => ({
    organizationId: row.organization_id,
    agentSlug: row.agent_slug,
    provider: row.provider as AgentProviderId,
    model: row.model,
    status: row.status,
    apiKeyHint: row.api_key_hint,
    lastVerifiedAt: row.last_verified_at,
    lastError: row.last_error,
    updatedAt: row.updated_at
  }));
}

export async function saveAgentApiCredential(input: {
  organizationId: string;
  agentSlug?: string;
  provider: AgentProviderId;
  model: string;
  apiKey: string;
  status: "verified" | "error";
  lastError?: string | null;
  updatedBy: string;
}): Promise<AgentApiCredentialSummary> {
  const admin = createAdminClient();
  const now = new Date().toISOString();
  const { data, error } = await admin
    .from("organization_agent_api_credentials")
    .upsert({
      organization_id: input.organizationId,
      agent_slug: input.agentSlug ?? "rubi",
      provider: input.provider,
      model: input.model,
      api_key_encrypted: await encryptOrganizationSecret(input.apiKey, input.organizationId),
      api_key_hint: maskKey(input.apiKey),
      status: input.status,
      last_verified_at: input.status === "verified" ? now : null,
      last_error: input.lastError ?? null,
      updated_by: input.updatedBy,
      updated_at: now
    }, { onConflict: "organization_id,agent_slug" })
    .select("organization_id, agent_slug, provider, model, status, api_key_hint, last_verified_at, last_error, updated_at")
    .single();
  if (error || !data) throw new Error("agent_api_credentials_save_failed");
  return {
    organizationId: data.organization_id,
    agentSlug: data.agent_slug,
    provider: data.provider as AgentProviderId,
    model: data.model,
    status: data.status,
    apiKeyHint: data.api_key_hint,
    lastVerifiedAt: data.last_verified_at,
    lastError: data.last_error,
    updatedAt: data.updated_at
  };
}

export async function deleteAgentApiCredential(organizationId: string, agentSlug = "rubi"): Promise<void> {
  const admin = createAdminClient();
  const { error } = await admin
    .from("organization_agent_api_credentials")
    .delete()
    .eq("organization_id", organizationId)
    .eq("agent_slug", agentSlug);
  if (error) throw new Error("agent_api_credentials_delete_failed");
}

/** Chave do Jev da organização (slug rubi-jev), só se verificada no painel. */
export async function resolveOrgJevCredential(
  organizationId: string
): Promise<{ apiKey: string; model: string } | null> {
  if (!organizationId) return null;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("organization_agent_api_credentials")
      .select("provider, model, api_key_encrypted, status")
      .eq("organization_id", organizationId)
      .eq("agent_slug", JEV_AGENT_SLUG)
      .maybeSingle();
    if (error || !data || data.provider !== "jev" || data.status !== "verified") return null;
    return {
      apiKey: await decryptOrganizationSecret(data.api_key_encrypted, organizationId),
      model: data.model
    };
  } catch {
    return null;
  }
}

/**
 * Credencial de Conversa da organização, estrita: só o cofre da própria
 * organização, só verificada, só o provedor esperado. Sem fallback de
 * ambiente — a redação da mãe nunca usa chave de outro lugar.
 */
export async function resolveOrgConversationCredential(
  organizationId: string
): Promise<ProviderSpec | null> {
  if (!organizationId) return null;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("organization_agent_api_credentials")
      .select("provider, model, api_key_encrypted, status")
      .eq("organization_id", organizationId)
      .eq("agent_slug", "rubi")
      .maybeSingle();
    if (error || !data || data.provider !== "groq" || data.status !== "verified") return null;
    return {
      provider: "groq",
      apiKey: await decryptOrganizationSecret(data.api_key_encrypted, organizationId),
      model: data.model,
      supportsTools: false
    };
  } catch {
    return null;
  }
}
