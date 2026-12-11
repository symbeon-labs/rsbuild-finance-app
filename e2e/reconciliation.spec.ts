import { expect, test } from "@playwright/test";

const email = process.env.E2E_EMAIL;
const password = process.env.E2E_PASSWORD;
const organizationId = process.env.E2E_ORGANIZATION_ID;

async function login(page: import("@playwright/test").Page) {
  await page.goto("/login");
  await page.locator('input[name="email"]').fill(email!);
  await page.locator('input[name="password"]').fill(password!);
  await page.getByRole("button", { name: /entrar no rsbuild/i }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 60_000 });
}

test.describe("conciliação bancária — QA somente leitura", () => {
  test.skip(!email || !password, "Configure E2E_EMAIL e E2E_PASSWORD para a conta QA");

  test.beforeEach(async ({ page }) => {
    await login(page);
    if (organizationId) {
      await page.goto(`/?organizationId=${encodeURIComponent(organizationId)}&tab=workspace`);
    }
    await page.getByRole("button", { name: /^conciliação$/i }).click();
    await page.getByRole("button", { name: /conciliação bancária/i }).click();
    await expect(page.getByRole("heading", { name: "Conciliação bancária", exact: true, level: 1 })).toBeVisible();
  });

  test("abre a fila pendente e exibe movimentos bancários", async ({ page }) => {
    await page.getByRole("button", { name: /pendentes \/ não casados/i }).click();
    await expect(page.getByText(/Títulos Omie \(Receber & Pagar\)/i)).toBeVisible();
    await expect(page.getByText(/Pendentes \/ Não Casados/i).first()).toBeVisible();
  });

  test("expande um movimento QA com títulos sugeridos sem efetivar baixa", async ({ page }) => {
    await page.getByRole("button", { name: /pendentes \/ não casados/i }).click();
    const titleMatchBadge = page.getByText(/\d+ títulos/i).first();
    await expect(titleMatchBadge).toBeVisible();
    await titleMatchBadge.click();
    const titleHeading = page.getByText(/Títulos Omie \(\d+\)/i).last();
    await expect(titleHeading).toBeVisible();
    await expect(page.getByRole("button", { name: /baixar/i }).first()).toBeVisible();
  });
});
