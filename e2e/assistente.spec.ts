import { expect, test } from "@playwright/test";

test.describe("Rubi na prévia local", () => {
  test("mostra o nome, os estados e não usa pet ou mascote", async ({ page }) => {
    await page.goto("/dev/assistente");
    await expect(page.getByRole("heading", { name: "Rubi" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Rubi, assistente RSBUILD" })).toBeVisible();
    const gallery = page.getByRole("region", { name: "Estados da Rubi" });
    await expect(gallery.getByText("Surpresa")).toBeVisible();
    await expect(gallery.getByText("Atenção")).toBeVisible();

    const text = await page.locator("body").innerText();
    expect(text.toLowerCase()).not.toContain("mascote");
    expect(text.toLowerCase()).not.toMatch(/\bpet\b/);
  });

  test("abre o menu de demonstração e o estado de atenção", async ({ page }) => {
    await page.goto("/dev/assistente");
    await page.getByRole("button", { name: "Rubi, assistente RSBUILD" }).click();
    await expect(page.getByRole("group", { name: "Ações da Rubi" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Guias de Ajuda" })).toBeVisible();

    await page.getByRole("button", { name: "Atenção", exact: true }).click();
    await expect(page.getByRole("button", { name: /Rubi, assistente RSBUILD, 2 avisos não lidos/ })).toBeVisible();
    await expect(page.getByText("2 avisos novos")).toBeVisible();
  });
});
