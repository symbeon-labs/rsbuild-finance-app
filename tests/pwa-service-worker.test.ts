import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const worker = readFileSync(join(process.cwd(), "public/sw.js"), "utf8");
const registration = readFileSync(
  join(process.cwd(), "app/components/pwa/pwa-service-worker.tsx"),
  "utf8"
);

test("service worker only intercepts same-origin immutable Next.js static assets", () => {
  assert.match(worker, /request\\.method === "GET"/);
  assert.match(worker, /request\\.mode !== "navigate"/);
  assert.match(worker, /url\\.origin === self\\.location\\.origin/);
  assert.match(worker, /url\\.pathname\\.startsWith\\(STATIC_PATH_PREFIX\\)/);
  assert.match(worker, /STATIC_PATH_PREFIX = "\\/_next\\/static\\/"/);
  assert.ok(worker.includes("cacheControl") && worker.includes("public"));
  assert.ok(worker.includes("immutable"));
});

test("service worker does not cache navigations, APIs, auth or Supabase routes", () => {
  assert.match(worker, /if \\(!isEligibleStaticRequest\\(request, url\\)\\) return/);
  assert.doesNotMatch(worker, /caches\\.open\\([^)]*\\).*\\/api/is);
  assert.doesNotMatch(worker, /STATIC_PATH_PREFIX\\s*=\\s*["'][^"']*(?:api|auth|supabase)/i);
});

test("service worker updates wait for explicit user action", () => {
  assert.doesNotMatch(worker, /self\\.skipWaiting\\(\\);\\s*\\n\\s*\\}\\);/);
  assert.match(worker, /RSBUILD_SKIP_WAITING/);
  assert.match(registration, /Atualizar aplicativo/);
  assert.match(registration, /refreshAfterUpdate = true|refreshAfterUpdate/);
});

test("registration failure cannot block the application", () => {
  assert.match(registration, /\\.catch\\(\\(\\) => \\{/);
});
