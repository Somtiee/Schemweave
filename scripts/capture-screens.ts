import { mkdirSync } from "node:fs";
import path from "node:path";
import { chromium, type Page } from "@playwright/test";

/**
 * Captures real screenshots of the running production build. Usage:
 *   npx tsx scripts/capture-screens.ts <before|after> [baseUrl]
 * It builds the procurement demo in a fresh browser profile, publishes and activates it, then visits each route in light
 * and dark themes and at phone width. Files go to docs/screenshots/phase08b/<set>/ as JPEG.
 */
const set = process.argv[2] ?? "after";
const base = process.argv[3] ?? "http://localhost:3100";
const out = path.resolve(__dirname, "..", "docs", "screenshots", "phase08b", set);
mkdirSync(out, { recursive: true });

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

async function shot(page: Page, name: string, fullPage = false) {
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(out, `${name}.jpg`), type: "jpeg", quality: 78, fullPage });
  console.log("saved", name);
}
async function theme(page: Page, mode: "light" | "dark") {
  await page.emulateMedia({ colorScheme: mode });
  await page.evaluate((m) => localStorage.setItem("theme", m), mode);
  await page.reload();
}

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: DESKTOP, colorScheme: "light" });
  const page = await context.newPage();
  page.setDefaultTimeout(120_000);

  await page.goto(`${base}/`);
  await page.evaluate(() => localStorage.setItem("theme", "light"));
  await page.reload();
  await shot(page, "landing-light-top");
  await shot(page, "landing-light-full", true);

  await page.goto(`${base}/projects/new`);
  await page.getByTestId("demo-build-procurement").click();
  await page.getByTestId("demo-status-procurement").filter({ hasText: "Built:" }).waitFor({ timeout: 240_000 });
  await shot(page, "new-project");

  await page.goto(`${base}/publish`);
  await page.getByTestId("publish-summary").fill("Capture build");
  await page.getByTestId("publish").click();
  await page.getByTestId("publish-message").filter({ hasText: "Published version 1" }).waitFor();
  await page.getByTestId("activate").first().click();
  await page.getByTestId("active-badge").waitFor();
  await shot(page, "publish");

  const routes: Array<[string, string]> = [
    ["/workspace", "workspace"],
    ["/import", "documents"],
    ["/explorer", "explorer"],
    ["/schema", "schema"],
    ["/rules", "rules"],
    ["/workflow", "workflow"],
    ["/lab", "lab"],
    ["/studio", "studio"],
    ["/history", "history"],
    ["/guard", "guard"],
    ["/analytics", "analytics"],
    ["/port", "port"],
    ["/runtime", "runtime-procurement"],
  ];
  for (const [route, name] of routes) {
    await page.goto(`${base}${route}`);
    await shot(page, `${name}-light`);
  }

  await theme(page, "dark");
  for (const [route, name] of [["/workspace", "workspace"], ["/schema", "schema"], ["/workflow", "workflow"], ["/runtime", "runtime-procurement"]] as const) {
    await page.goto(`${base}${route}`);
    await shot(page, `${name}-dark`);
  }
  await page.goto(`${base}/`);
  await shot(page, "landing-dark-top");

  await theme(page, "light");
  await page.setViewportSize(PHONE);
  for (const [route, name] of [["/", "landing"], ["/workspace", "workspace"], ["/schema", "schema"], ["/workflow", "workflow"], ["/runtime", "runtime-procurement"]] as const) {
    await page.goto(`${base}${route}`);
    await shot(page, `${name}-mobile`);
  }
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
