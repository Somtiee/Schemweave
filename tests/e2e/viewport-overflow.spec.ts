import { expect, test } from "@playwright/test";
import { ROUTES } from "../../src/lib/routes";

const WIDTHS = [360, 390, 768, 1024, 1440, 1920];

test.describe("viewport overflow and not-found", () => {
  test("has 22 routes", () => {
    expect(ROUTES).toHaveLength(22);
  });

  for (const width of WIDTHS) {
    for (const route of ROUTES) {
      test(`${route.path} has no horizontal page scroll at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        const response = await page.goto(route.path);
        expect(response?.status()).toBe(200);
        await page.waitForLoadState("networkidle");
        const sizes = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
        expect(sizes.scroll).toBe(sizes.client);
      });
    }
  }

  test("shows the not-found page with a link to the landing page", async ({ page }) => {
    const response = await page.goto("/this-route-does-not-exist");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    const link = page.getByTestId("not-found").getByRole("link");
    await expect(link).toHaveAttribute("href", "/");
    await link.click();
    await expect(page).toHaveURL(/\/$/);
  });
});
