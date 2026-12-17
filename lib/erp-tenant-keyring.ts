/**
 * RSBUILD OS · Tenant ERP Keyring (server-only)
 *
 * Each organization receives an independent 256-bit DEK. The DEK is wrapped
 * with the infrastructure KEK and persisted in a service-role-only table.
 * The KEK must be explicitly configured; no Supabase secret fallback is used.
 */
import "server-only";
import { randomBytes } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { decryptSecretForTenant, encryptSecretForTenant } from "@/lib/erp-credentials";

const KEYRING_TABLE = "organization_erp_keyrings";

function resolveKek(): string {
  const key = process.env.ERP_CREDENTIALS_ENCRYPTION_KEY;
  if (!key || key.trim().length < 32) {
    throw new Error("ERP_CREDENTIALS_ENCRYPTION_KEY ausente ou fraca; cofre ERP bloqueado por segurança.");
  }
  return key;
}

export async function getOrCreateOrganizationDek(organizationId: string): Promise<string> {
  if (!organizationId) throw new Error("organizationId obrigatório.");
  const admin = createAdminClient();

  const { data: existing, error: lookupError } = await admin
    .from(KEYRING_TABLE)
    .select("dek_wrapped")
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (lookupError) throw new Error("Não foi possível consultar o keyring desta organização.");
  if (existing?.dek_wrapped) {
    const dek = decryptSecretForTenant(existing.dek_wrapped, resolveKek(), organizationId);
    if (Buffer.from(dek, "base64").length !== 32) {
      throw new Error("DEK armazenada possui tamanho inválido.");
    }
    return dek;
  }

  const dek = randomBytes(32).toString("base64");
  const wrapped = encryptSecretForTenant(dek, resolveKek(), organizationId);
  const { error: insertError } = await admin.from(KEYRING_TABLE).insert({
    organization_id: organizationId,
    dek_wrapped: wrapped,
    key_version: 1,
  });

  if (insertError) {
    // A concorrência pode fazer outra requisição criar a chave primeiro.
    const { data: raced, error: raceError } = await admin
      .from(KEYRING_TABLE)
      .select("dek_wrapped")
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (raceError || !raced?.dek_wrapped) {
      throw new Error("Não foi possível provisionar a chave criptográfica desta organização.");
    }
    const racedDek = decryptSecretForTenant(raced.dek_wrapped, resolveKek(), organizationId);
    if (Buffer.from(racedDek, "base64").length !== 32) {
      throw new Error("DEK concorrente possui tamanho inválido.");
    }
    return racedDek;
  }

  return dek;
}

export async function encryptOrganizationSecret(
  plainText: string,
  organizationId: string
): Promise<string> {
  const dek = await getOrCreateOrganizationDek(organizationId);
  return encryptSecretForTenant(plainText, dek, organizationId);
}

export async function decryptOrganizationSecret(
  cipherText: string,
  organizationId: string
): Promise<string> {
  const dek = await getOrCreateOrganizationDek(organizationId);
  return decryptSecretForTenant(cipherText, dek, organizationId);
}
