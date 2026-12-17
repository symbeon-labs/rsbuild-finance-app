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
import { decryptSecret, decryptSecretForTenant, encryptSecretForTenant } from "@/lib/erp-credentials";

const KEYRING_TABLE = "organization_erp_keyrings";

function resolveKek(): string {
  const key = process.env.ERP_CREDENTIALS_ENCRYPTION_KEY;
  if (!key || key.trim().length < 32) {
    throw new Error("ERP_CREDENTIALS_ENCRYPTION_KEY ausente ou fraca; cofre ERP bloqueado por segurança.");
  }
  return key;
}

async function readOrganizationDek(organizationId: string): Promise<string | null> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from(KEYRING_TABLE)
    .select("dek_wrapped")
    .eq("organization_id", organizationId)
    .maybeSingle();

  if (error) throw new Error("Não foi possível consultar o keyring desta organização.");
  if (!data?.dek_wrapped) return null;

  const dek = decryptSecretForTenant(data.dek_wrapped, resolveKek(), organizationId);
  if (Buffer.from(dek, "base64").length !== 32) {
    throw new Error("DEK armazenada possui tamanho inválido.");
  }
  return dek;
}

export async function getOrganizationDek(organizationId: string): Promise<string> {
  if (!organizationId) throw new Error("organizationId obrigatório.");
  const dek = await readOrganizationDek(organizationId);
  if (!dek) throw new Error("Keyring não provisionado para esta organização.");
  return dek;
}

export async function getOrCreateOrganizationDek(organizationId: string): Promise<string> {
  if (!organizationId) throw new Error("organizationId obrigatório.");
  const existing = await readOrganizationDek(organizationId);
  if (existing) return existing;

  const dek = randomBytes(32).toString("base64");
  const wrapped = encryptSecretForTenant(dek, resolveKek(), organizationId);
  const admin = createAdminClient();
  const { error: insertError } = await admin.from(KEYRING_TABLE).insert({
    organization_id: organizationId,
    dek_wrapped: wrapped,
    key_version: 1,
  });

  if (insertError) {
    // Another request may have provisioned the key concurrently.
    const racedDek = await readOrganizationDek(organizationId);
    if (racedDek) return racedDek;
    throw new Error("Não foi possível provisionar a chave criptográfica desta organização.");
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
  // Legacy v1 records remain readable during the transition; every new write is v2.
  if (cipherText.startsWith("enc:v1:")) return decryptSecret(cipherText);
  const dek = await getOrganizationDek(organizationId);
  return decryptSecretForTenant(cipherText, dek, organizationId);
}
