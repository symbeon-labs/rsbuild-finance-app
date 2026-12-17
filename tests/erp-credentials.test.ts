import test from "node:test";
import assert from "node:assert/strict";
import {
  decryptSecret,
  decryptSecretForTenant,
  encryptSecret,
  encryptSecretForTenant,
  maskKey,
} from "../lib/erp-credentials";

const TEST_MASTER_KEY = "test-master-secret-key-at-least-32-chars";
const TEST_DEK = "dGVzdC1kZWstMzItYnl0ZXMtZXhhY3RseS0xMjM0NQ==";

test("legacy encrypt/decrypt round-trip remains compatible", () => {
  const secret = "omie-super-secret-987654321";
  const encrypted = encryptSecret(secret, TEST_MASTER_KEY);
  assert.ok(encrypted.startsWith("enc:v1:"));
  assert.ok(!encrypted.includes(secret));
  assert.equal(decryptSecret(encrypted, TEST_MASTER_KEY), secret);
});

test("tenant encryption binds ciphertext to the organization id", () => {
  const encrypted = encryptSecretForTenant("omie-secret", TEST_DEK, "org-a");
  assert.ok(encrypted.startsWith("enc:v2:"));
  assert.equal(decryptSecretForTenant(encrypted, TEST_DEK, "org-a"), "omie-secret");
  assert.throws(() => decryptSecretForTenant(encrypted, TEST_DEK, "org-b"));
});

test("tenant ciphertext rejects tampering and wrong DEKs", () => {
  const encrypted = encryptSecretForTenant("secret-value", TEST_DEK, "org-a");
  const parts = encrypted.split(":");
  parts[parts.length - 1] = parts[parts.length - 1].replace(/^./, (c) => (c === "a" ? "b" : "a"));
  assert.throws(() => decryptSecretForTenant(parts.join(":"), TEST_DEK, "org-a"));
  assert.throws(() => decryptSecretForTenant(encrypted, "different-key-material-32-bytes", "org-a"));
});

test("tenant-wrapped DEKs cannot be moved between organizations", () => {
  const wrapped = encryptSecretForTenant(TEST_DEK, TEST_MASTER_KEY, "org-a");
  assert.equal(decryptSecretForTenant(wrapped, TEST_MASTER_KEY, "org-a"), TEST_DEK);
  assert.throws(() => decryptSecretForTenant(wrapped, TEST_MASTER_KEY, "org-b"));
});

test("maskKey hides middle characters", () => {
  assert.equal(maskKey("1234567890abcdef"), "1234••••cdef");
  assert.equal(maskKey("short"), "••••••");
});
