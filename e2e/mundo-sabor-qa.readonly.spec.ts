import { test, expect } from "@playwright/test";

const QA_ORGANIZATION_ID = "550e8400-e29b-41d4-a716-446655440002";

test.describe("Mundo do Sabor QA — smoke read-only", () => {
  test("autentica e carrega o workspace QA", async ({ page }) => {
    const email = process.env.E2E_QA_EMAIL;
    const password = process.env.E2E_QA_PASSWORD;

    test.skip(!email || !password, "Configure E2E_QA_EMAIL e E2E_QA_PASSWORD nos secrets do GitHub.");

    await page.goto("/login");
    await page.getByLabel("E-mail corporativo").fill(email!);
    await page.getByLabel("Senha").fill(password!);
    await page.getByRole("button", { name: "Entrar no RSBUILD OS" }).click();

    await expect(page).not.toHaveURL(/\/login(?:\?|$)/, { timeout: 30_000 });
    await page.goto(`/?organizationId=${QA_ORGANIZATION_ID}&setup=1`);

    await expect(page.getByText("Mundo do Sabor QA", { exact: false }).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Workspace operacional de", { exact: false })).toBeVisible();

    // Read-only: não importa arquivos, não confirma matching, não baixa,
    // não estorna e não aciona decisões ou sincronização com ERP.
  });
});
