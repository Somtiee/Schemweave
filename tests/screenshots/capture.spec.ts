import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const OUT = path.resolve(__dirname, "..", "..", "docs", "screenshots");

async function shot(page: Page, name: string, fullPage = false) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage });
}

test("captures desktop and mobile screenshots of the real application", async ({ page }) => {
  // Desktop, light.
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await shot(page, "desktop-landing-hero-light");
  await shot(page, "desktop-landing-full-light", true);
  await page.goto("/demo");
  await shot(page, "desktop-demo-light", true);

  // Seed a project from the sample through the real UI, then capture the workspace.
  await page.goto("/projects/new");
  await shot(page, "desktop-new-project-light");
  await page.getByTestId("create-sample").click();
  await expect(page.getByTestId("stat-entities")).toHaveText("2");
  await shot(page, "desktop-workspace-overview-light", true);
  for (const [route, name] of [
    ["/schema", "schema"],
    ["/workflow", "workflow"],
    ["/guard", "validation"],
    ["/rules", "rules"],
    ["/studio", "studio-planned"],
  ] as const) {
    await page.goto(route);
    await shot(page, `desktop-${name}-light`);
  }
  await page.goto("/workspace");
  await page.keyboard.press("Control+K");
  await page.getByTestId("palette-input").fill("s");
  await shot(page, "desktop-command-palette-light");
  await page.keyboard.press("Escape");

  // Desktop, dark.
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.goto("/");
  await shot(page, "desktop-landing-hero-dark");
  await page.goto("/workspace");
  await shot(page, "desktop-workspace-overview-dark");
  await page.goto("/workflow");
  await shot(page, "desktop-workflow-dark");

  // Mobile, light.
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await shot(page, "mobile-landing-hero-light");
  await shot(page, "mobile-landing-full-light", true);
  await page.getByTestId("site-menu-toggle").click();
  await shot(page, "mobile-landing-menu-light");
  await page.keyboard.press("Escape");
  await page.goto("/workspace");
  await shot(page, "mobile-workspace-overview-light", true);
  await page.getByTestId("mobile-nav-toggle").click();
  await shot(page, "mobile-workspace-drawer-light");
  await page.keyboard.press("Escape");
  await page.goto("/workflow");
  await shot(page, "mobile-workflow-light");
  await page.goto("/projects/new");
  await shot(page, "mobile-new-project-light", true);
});
