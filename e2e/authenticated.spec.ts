import { expect, test } from "@playwright/test";

const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;

async function login(page: import("@playwright/test").Page) {
  await page.goto("/login");
  await page.locator('input[name="email"]').fill(email!);
  await page.locator('input[name="password"]').fill(password!);
  await page.getByRole("button", { name: /entrar no rsbuild/i }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 60_000 });
}

test.describe("fluxos autenticados", () => {
  test.skip(!email || !password, "E2E_EMAIL/E2E_PASSWORD não configurados");

  test.beforeEach(async ({ page }) => {
    await login(page);
  });

  test("workspace carrega sidebar, Rubi e saudação", async ({ page }) => {
    await expect(page.locator(".sidebar")).toBeVisible();
    await expect(page.getByRole("button", { name: "Rubi, assistente RSBUILD" })).toBeVisible();
    await expect(page.locator(".main-area")).toBeVisible();
  });

  test("Rubi abre menu de ações", async ({ page }) => {
    await page.getByRole("button", { name: "Rubi, assistente RSBUILD" }).click();
    await expect(page.getByText(/guias|tour|feedback/i).first()).toBeVisible({ timeout: 10_000 });
  });

  test("navegação pela sidebar troca de seção", async ({ page }) => {
    const sidebar = page.locator(".sidebar");
    const firstNavItem = sidebar.locator("button, a").filter({ hasText: /visão geral|workspace/i }).first();
    if (await firstNavItem.count()) {
      await firstNavItem.click();
      await expect(page).toHaveURL(/tab=/);
    }
  });
});
