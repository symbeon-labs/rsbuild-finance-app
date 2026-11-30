import { expect, test } from "@playwright/test";

test.describe("smoke — páginas públicas", () => {
  test("login renderiza formulário de acesso", async ({ page }) => {
    await page.goto("/login");
    await expect(page.locator('input[name="email"]')).toBeVisible();
    await expect(page.locator('input[name="password"]')).toBeVisible();
    await expect(page.locator("button.login-submit")).toBeVisible();
  });

  test("página institucional carrega", async ({ page }) => {
    const response = await page.goto("/institucional");
    expect(response?.ok()).toBeTruthy();
    await expect(page.locator("body")).not.toBeEmpty();
  });

  test("rota protegida redireciona para login quando deslogado", async ({ page }) => {
    await page.goto("/");
    await page.waitForURL(/login|onboarding|organization/i, { timeout: 15_000 });
    await expect(page).toHaveURL(/login|onboarding|organization/i);
  });
});
