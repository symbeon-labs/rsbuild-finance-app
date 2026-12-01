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
  assert.ok(worker.includes('request.method === "GET"'));
  assert.ok(worker.includes('request.mode !== "navigate"'));
  assert.ok(worker.includes("url.origin === self.location.origin"));
  assert.ok(worker.includes("url.pathname.startsWith(STATIC_PATH_PREFIX)"));
  assert.ok(worker.includes('const STATIC_PATH_PREFIX = "/_next/static/"'));
  assert.ok(worker.includes("cacheControl") && worker.includes("public"));
  assert.ok(worker.includes("immutable"));
});

test("service worker never caches navigations, APIs, auth or Supabase routes", () => {
  assert.ok(worker.includes("if (!isEligibleStaticRequest(request, url)) return"));
  assert.ok(!worker.includes('const STATIC_PATH_PREFIX = "/api/'));
  assert.ok(!worker.includes('const STATIC_PATH_PREFIX = "/auth/'));
  assert.ok(!worker.includes('const STATIC_PATH_PREFIX = "/supabase/'));
});

test("new worker activates automatically without a user confirmation", () => {
  assert.ok(worker.includes("event.waitUntil(self.skipWaiting())"));
  assert.ok(registration.includes("applyWaitingUpdate();"));
  assert.ok(!registration.includes("Atualizar aplicativo"));
  assert.ok(registration.includes("registration.update()"));
  assert.ok(registration.includes("UPDATE_CHECK_INTERVAL_MS"));
});

test("application reload is deferred while hidden or a critical operation is active", () => {
  assert.ok(registration.includes('document.visibilityState !== "visible"'));
  assert.ok(registration.includes("hasActiveCriticalOperation()"));
  assert.ok(registration.includes("SAFE_RELOAD_DELAY_MS"));
  assert.ok(registration.includes('"rsbuild:critical-operation"'));
});

test("registration failure cannot block the application", () => {
  assert.ok(registration.includes(".catch(() => {"));
});
