import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const installPrompt = readFileSync(
  join(process.cwd(), "app/components/pwa/pwa-install-prompt.tsx"),
  "utf8"
);
const sidebar = readFileSync(
  join(process.cwd(), "app/components/shell/sidebar.tsx"),
  "utf8"
);
const layout = readFileSync(join(process.cwd(), "app/layout.tsx"), "utf8");
const styles = readFileSync(join(process.cwd(), "app/pwa-install.css"), "utf8");

test("install UI uses the native browser prompt when available", () => {
  assert.ok(installPrompt.includes('"beforeinstallprompt"'));
  assert.ok(installPrompt.includes("event.preventDefault()"));
  assert.ok(installPrompt.includes("installEvent.prompt()"));
  assert.ok(installPrompt.includes('"appinstalled"'));
});

test("iOS receives Add to Home Screen guidance without a native prompt", () => {
  assert.ok(installPrompt.includes("isIosDevice"));
  assert.ok(installPrompt.includes("Adicionar à Tela de Início"));
  assert.ok(installPrompt.includes("Abra esta página no Safari"));
  assert.ok(installPrompt.includes("Compartilhar"));
});

test("installed applications do not receive a redundant install prompt", () => {
  assert.ok(installPrompt.includes('matchMedia("(display-mode: standalone)")'));
  assert.ok(installPrompt.includes("if (isStandalone()) return"));
  assert.ok(styles.includes("@media (display-mode: standalone)"));
});

test("mobile navigation exposes the active section and keyboard focus", () => {
  assert.ok(sidebar.includes('aria-label="Navegação principal"'));
  assert.ok(sidebar.includes('aria-current={section === item.id ? "page" : undefined}'));
  assert.ok(sidebar.includes('type="button"'));
  assert.ok(styles.includes(".nav-list .nav-item:focus-visible"));
});

test("install experience is mounted at the application root", () => {
  assert.ok(layout.includes("<PwaInstallPrompt />"));
  assert.ok(layout.includes('./pwa-install.css'));
});
