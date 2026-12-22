import { expect, test } from "@playwright/test";

/**
 * Jornada provada no QA (2026-12-21): Entradas -> próximo passo ->
 * Conciliar agora -> mesa Pendentes -> filtros Exato/banco -> modal
 * Confirmar conferência. Em dado real o teste para no modal e cancela:
 * quem confirma conferência/baixa é o operador. A decisão persistida e os
 * contadores são cobertos por tests/reconciliation-journey-e2e.test.ts.
 */
const email = process.env.E2E_QA_EMAIL || process.env.E2E_EMAIL;
const password = process.env.E2E_QA_PASSWORD || process.env.E2E_PASSWORD;
const organizationId =
  process.env.E2E_ORGANIZATION_ID || "550e8400-e29b-41d4-a716-446655440002";

test.describe("conciliação — jornada Entradas até o modal (QA)", () => {
  test.skip(!email || !password, "Configure E2E_QA_EMAIL e E2E_QA_PASSWORD");

  test("próximo passo leva à mesa, filtro exato e modal abre sem confirmar", async ({ page }) => {
    await page.goto("/login");
    await page.locator('input[name="email"]').fill(email!);
    await page.locator('input[name="password"]').fill(password!);
    await page.getByRole("button", { name: /entrar no rsbuild/i }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 60_000 });

    await page.goto(`/?organizationId=${organizationId}&tab=integracao-omie`);
    await expect(page.getByText(/próximo passo/i).first()).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: /conciliar agora/i }).click();

    await expect(page.getByLabel(/filtros da mesa/i)).toBeVisible({ timeout: 30_000 });
    await page.getByLabel(/situação do match/i).selectOption("exact");
    await expect(page.getByText(/neste recorte/i)).toBeVisible();

    const confirm = page.getByRole("button", { name: /confirmar conferência/i }).first();
    if (await confirm.isVisible().catch(() => false)) {
      await confirm.click();
      await expect(page.getByRole("dialog")).toContainText(/já está liquidado no Omie/i);
      await page.getByRole("button", { name: /cancelar/i }).click();
    }
  });

  test("modal da baixa: valor editável e justificativa de exceção, sem confirmar", async ({ page }) => {
    await page.goto("/login");
    await page.locator('input[name="email"]').fill(email!);
    await page.locator('input[name="password"]').fill(password!);
    await page.getByRole("button", { name: /entrar no rsbuild/i }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 60_000 });

    await page.goto(`/?organizationId=${organizationId}&tab=integracao-omie`);
    await page.getByRole("button", { name: /conciliar agora/i }).click();
    await expect(page.getByLabel(/filtros da mesa/i)).toBeVisible({ timeout: 30_000 });

    // Em dado real o teste para no modal e cancela: quem baixa é o operador.
    const baixar = page.getByRole("button", { name: /baixar agora|baixar parcial/i }).first();
    if (await baixar.isVisible().catch(() => false)) {
      await baixar.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toContainText(/confirmar baixa/i);
      const valor = dialog.getByLabel(/valor da baixa/i);
      await expect(valor).toBeVisible();
      // Editar para parcial revela a justificativa obrigatória da exceção.
      await valor.fill("1,00");
      await expect(dialog.getByLabel(/justificativa da baixa parcial/i)).toBeVisible();
      await expect(dialog.getByRole("button", { name: /confirmar baixa parcial/i })).toBeDisabled();
      await page.getByRole("button", { name: /cancelar/i }).click();
      await expect(dialog).toBeHidden();
    }
  });
});
