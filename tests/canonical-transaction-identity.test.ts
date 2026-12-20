import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { buildCanonicalTransactionIdentity } from "../lib/finance-persistence";

const base = {
  sourceKind: "ofx" as const,
  sourceRecordId: "FIT123",
  institutionCode: "0341",
  institutionName: "Itaú Unibanco",
  institutionIdentificationStatus: "identified" as const,
  branchId: "0001",
  accountNumber: "12345-6",
  date: "2026-12-18",
  amountMinor: 12590,
  direction: "saída",
  description: "Pagamento",
  artifactSha256: "a".repeat(64),
  rowIndex: 0
};

test("canonical identity is stable across artifact copies when a native id and account scope exist", () => {
  const first = buildCanonicalTransactionIdentity(base);
  const second = buildCanonicalTransactionIdentity({ ...base, artifactSha256: "b".repeat(64), rowIndex: 9 });
  assert.equal(first.status, "strong");
  assert.equal(second.status, "strong");
  assert.equal(first.identity, second.identity);
});

test("corrected transaction attributes do not change a stable FITID identity", () => {
  const original = buildCanonicalTransactionIdentity(base);
  const corrected = buildCanonicalTransactionIdentity({
    ...base,
    date: "2026-12-19",
    amountMinor: 12600,
    direction: "entrada",
    description: "Pagamento corrigido"
  });
  assert.equal(original.status, "strong");
  assert.equal(corrected.status, "strong");
  assert.equal(original.identity, corrected.identity);
});

test("same FITID in different accounts does not collide", () => {
  const first = buildCanonicalTransactionIdentity(base);
  const second = buildCanonicalTransactionIdentity({ ...base, accountNumber: "99999-0" });
  assert.notEqual(first.identity, second.identity);
});

test("same FITID in different institutions does not collide", () => {
  const first = buildCanonicalTransactionIdentity(base);
  const second = buildCanonicalTransactionIdentity({ ...base, institutionCode: "0237" });
  assert.notEqual(first.identity, second.identity);
});

test("bank codes are canonicalized without leading zeroes", () => {
  const first = buildCanonicalTransactionIdentity(base);
  const second = buildCanonicalTransactionIdentity({ ...base, institutionCode: "341" });
  assert.equal(first.identity, second.identity);
});

test("rows without a source id remain ambiguous and only replay-dedupe within the same artifact row", () => {
  const first = buildCanonicalTransactionIdentity({ ...base, sourceRecordId: null });
  const replay = buildCanonicalTransactionIdentity({ ...base, sourceRecordId: null });
  const anotherArtifact = buildCanonicalTransactionIdentity({
    ...base, sourceRecordId: null, artifactSha256: "b".repeat(64)
  });
  assert.equal(first.status, "ambiguous");
  assert.equal(first.strategy, "artifact_replay");
  assert.equal(first.identity, replay.identity);
  assert.notEqual(first.identity, anotherArtifact.identity);
  assert.equal(first.reason, "source_record_id_missing");
});

test("CSV rows without an explicitly parsed provider id remain ambiguous", () => {
  const result = buildCanonicalTransactionIdentity({ ...base, sourceKind: "csv", sourceRecordId: null });
  assert.equal(result.status, "ambiguous");
  assert.equal(result.reason, "source_record_id_missing");
});

test("a source id without a resolved account is not promoted to a global identity", () => {
  const result = buildCanonicalTransactionIdentity({
    ...base, accountNumber: null, accountScopeId: null
  });
  assert.equal(result.status, "ambiguous");
  assert.equal(result.reason, "account_scope_missing");
});

test("identity encoding is unambiguous when source identifiers contain separators", () => {
  const first = buildCanonicalTransactionIdentity({ ...base, sourceRecordId: "FIT|123" });
  const second = buildCanonicalTransactionIdentity({ ...base, sourceRecordId: "FIT" });
  assert.notEqual(first.identity, second.identity);
});

test("identity keys can be hashed into the 64-character database contract", () => {
  const result = buildCanonicalTransactionIdentity(base);
  const key = createHash("sha256").update(result.identity).digest("hex");
  assert.match(key, /^[a-f0-9]{64}$/);
});

test("invalid amount, date and artifact references are rejected", () => {
  assert.throws(() => buildCanonicalTransactionIdentity({ ...base, amountMinor: -1 }), RangeError);
  assert.throws(() => buildCanonicalTransactionIdentity({ ...base, date: "2026-02-30" }), RangeError);
  assert.throws(() => buildCanonicalTransactionIdentity({ ...base, artifactSha256: "invalid" }), RangeError);
});


test("unrecognized institution metadata cannot produce a strong identity", () => {
  const result = buildCanonicalTransactionIdentity({
    ...base,
    institutionCode: "9999",
    institutionName: "Instituição não catalogada (código 9999)",
    institutionIdentificationStatus: "unrecognized"
  });
  assert.equal(result.status, "ambiguous");
  assert.equal(result.reason, "institution_scope_unverified");
});

test("missing institution metadata cannot produce a strong identity", () => {
  const result = buildCanonicalTransactionIdentity({
    ...base,
    institutionCode: null,
    institutionName: "Instituição não identificada",
    institutionIdentificationStatus: "missing"
  });
  assert.equal(result.status, "ambiguous");
  assert.equal(result.reason, "institution_scope_unverified");
});

test("identified institution metadata still permits a strong identity", () => {
  const result = buildCanonicalTransactionIdentity({
    ...base,
    institutionIdentificationStatus: "identified"
  });
  assert.equal(result.status, "strong");
});
