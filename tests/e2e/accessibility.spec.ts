import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function seedSample(page: Page) {
  await page.goto("/projects/new");
  await page.getByTestId("create-sample").click();
  await expect(page).toHaveURL(/\/workspace$/);
  await expect(page.getByTestId("stat-entities")).toHaveText("2");
}

const PUBLIC = ["/", "/demo", "/features", "/docs"];
const WORKSPACE = ["/workspace", "/projects/new", "/schema", "/rules", "/workflow", "/lab", "/guard", "/studio", "/import", "/port", "/data", "/settings"];

for (const scheme of ["light", "dark"] as const) {
  for (const route of PUBLIC) {
    test(`has no WCAG 2 A or AA violations on ${route} (${scheme}, desktop)`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(route);
      await page.waitForLoadState("networkidle");
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    });
  }

  test(`has no WCAG violations across the workspace with a project (${scheme})`, async ({ page }) => {
    test.setTimeout(120000);
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1440, height: 900 });
    await seedSample(page);
    for (const route of WORKSPACE) {
      await page.goto(route);
      await page.waitForLoadState("networkidle");
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
      expect(results.violations.map((v) => `${route} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), route).toEqual([]);
    }
  });
}

test("has no WCAG violations on a phone for the landing page, the workspace and an open drawer", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedSample(page);
  for (const route of ["/", "/workspace", "/schema", "/projects/new"]) {
    await page.goto(route);
    await page.waitForLoadState("networkidle");
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect(results.violations.map((v) => `${route} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), route).toEqual([]);
  }
  await page.goto("/workspace");
  await page.getByTestId("mobile-nav-toggle").click();
  await expect(page.getByRole("dialog", { name: "Navigation" })).toBeVisible();
  const drawer = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(drawer.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
});
