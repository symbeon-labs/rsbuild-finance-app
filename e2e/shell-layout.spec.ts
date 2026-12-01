import { expect, test } from "@playwright/test";

const VIEWPORTS = [
  { width: 1024, height: 768 },
  { width: 820, height: 1180 }
] as const;

test.describe("casca do workspace no tablet", () => {
  for (const viewport of VIEWPORTS) {
    test(`abas e Rubi cabem em ${viewport.width}x${viewport.height}`, async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem("pet-first-visit", "true"));
      await page.setViewportSize({ ...viewport });
      await page.goto("/dev/shell");
      await expect(page.getByRole("button", { name: "Conciliação" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Rubi, assistente RSBUILD" })).toBeVisible();

      const layout = await page.evaluate(() => {
        const sidebar = document.querySelector(".sidebar")!.getBoundingClientRect();
        const tabs = [...document.querySelectorAll(".module-tab")].map((node) => {
          const box = node.getBoundingClientRect();
          return { text: node.textContent?.trim() ?? "", right: box.right, left: box.left, bottom: box.bottom };
        });
        const nav = [...document.querySelectorAll(".nav-item")].map((node) => node.getBoundingClientRect().right);
        const rubi = document.querySelector(".rs-rubi-anchor")!.getBoundingClientRect();
        const back = [...document.querySelectorAll("button")].find((node) => node.textContent?.includes("Central de Controle"))!.getBoundingClientRect();
        const overlaps = !(rubi.right < back.left || rubi.left > back.right || rubi.bottom < back.top || rubi.top > back.bottom);
        return {
          sidebarRight: sidebar.right,
          sidebarLeft: sidebar.left,
          tabs,
          navRight: Math.max(...nav, 0),
          rubi: { x: rubi.x, y: rubi.y, right: rubi.right, bottom: rubi.bottom },
          viewport: { w: window.innerWidth, h: window.innerHeight },
          overlaps,
          scrollWidth: document.documentElement.scrollWidth
        };
      });

      for (const tab of layout.tabs) {
        expect(tab.right, tab.text).toBeLessThanOrEqual(layout.sidebarRight + 1);
        expect(tab.left, tab.text).toBeGreaterThanOrEqual(layout.sidebarLeft - 1);
      }
      expect(layout.navRight).toBeLessThanOrEqual(layout.sidebarRight + 1);
      expect(layout.rubi.bottom).toBeGreaterThan(layout.viewport.h - 120);
      expect(layout.rubi.right).toBeGreaterThan(layout.viewport.w - 120);
      expect(layout.rubi.right).toBeLessThanOrEqual(layout.viewport.w - 8);
      expect(layout.rubi.bottom).toBeLessThanOrEqual(layout.viewport.h - 8);
      expect(layout.overlaps).toBe(false);
      expect(layout.scrollWidth).toBeLessThanOrEqual(layout.viewport.w + 1);
      const sidebar = page.locator(".sidebar");
      await sidebar.evaluate((node) => {
        node.scrollTop = node.scrollHeight;
      });
      const sair = await page.getByRole("button", { name: "Sair" }).boundingBox();
      const side = await sidebar.boundingBox();
      expect(sair).not.toBeNull();
      expect(side).not.toBeNull();
      expect(sair!.y).toBeGreaterThanOrEqual(side!.y - 1);
      expect(sair!.y + sair!.height).toBeLessThanOrEqual(side!.y + side!.height + 1);
      expect(sair!.x + sair!.width).toBeLessThanOrEqual(side!.x + side!.width + 1);
    });
  }
});
