/**
 * RSBUILD OS · ERP Credentials Crypto & Masking (server-only)
 *
 * AES-256-GCM envelope encryption primitives. v1 remains readable for controlled
 * migration; tenant-scoped secrets use v2 with organization-bound AAD.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const CIPHER_ALGO = "aes-256-gcm";
const LEGACY_PREFIX = "enc:v1:";
const AAD_PREFIX = "enc:v2:";

function resolveMasterKey(overrideSecret?: string): Buffer {
  const secret =
    overrideSecret ??
    process.env.ERP_CREDENTIALS_ENCRYPTION_KEY ??
    process.env.SUPABASE_SECRET_KEY ??
    process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!secret || secret.trim().length < 16) {
    throw new Error(
      "Chave mestra de criptografia ausente no servidor (ERP_CREDENTIALS_ENCRYPTION_KEY)."
    );
  }

  return createHash("sha256").update(secret, "utf8").digest();
}

function encrypt(plainText: string, key: Buffer, aad?: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(CIPHER_ALGO, key, iv);
  if (aad) cipher.setAAD(Buffer.from(aad, "utf8"));
  const encrypted = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const prefix = aad ? AAD_PREFIX : LEGACY_PREFIX;
  return `${prefix}${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}`;
}

function decrypt(cipherText: string, key: Buffer, aad?: string): string {
  const prefix = aad ? AAD_PREFIX : LEGACY_PREFIX;
  if (!cipherText.startsWith(prefix)) {
    throw new Error("Formato de credencial criptografada inválido.");
  }
  const parts = cipherText.slice(prefix.length).split(":");
  if (parts.length !== 3) throw new Error("Estrutura de credencial criptografada corrompida.");

  const [ivHex, tagHex, dataHex] = parts;
  if (!/^[0-9a-f]{24}$/i.test(ivHex) || !/^[0-9a-f]{32}$/i.test(tagHex) || !/^(?:[0-9a-f]{2})*$/i.test(dataHex)) {
    throw new Error("Payload criptográfico malformado.");
  }

  const decipher = createDecipheriv(CIPHER_ALGO, key, Buffer.from(ivHex, "hex"));
  if (aad) decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

/** Compatibilidade legada: criptografia direta com a chave de infraestrutura. */
export function encryptSecret(plainText: string, overrideSecret?: string): string {
  return encrypt(plainText, resolveMasterKey(overrideSecret));
}

/** Compatibilidade legada: descriptografa somente payloads enc:v1. */
export function decryptSecret(cipherText: string, overrideSecret?: string): string {
  return decrypt(cipherText, resolveMasterKey(overrideSecret));
}

/** Criptografia com AAD vinculada ao tenant; usada para envolver DEKs e segredos. */
export function encryptSecretForTenant(
  plainText: string,
  tenantKey: string,
  organizationId: string
): string {
  if (!organizationId) throw new Error("organizationId obrigatório para criptografia por tenant.");
  return encrypt(plainText, resolveMasterKey(tenantKey), `rsbuild:erp:tenant:${organizationId}:v2`);
}

export function decryptSecretForTenant(
  cipherText: string,
  tenantKey: string,
  organizationId: string
): string {
  if (!organizationId) throw new Error("organizationId obrigatório para descriptografia por tenant.");
  return decrypt(cipherText, resolveMasterKey(tenantKey), `rsbuild:erp:tenant:${organizationId}:v2`);
}

/** Mascaramento seguro de App Key para a interface. */
export function maskKey(key: string): string {
  const clean = key.trim();
  if (clean.length <= 6) return "••••••";
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}
