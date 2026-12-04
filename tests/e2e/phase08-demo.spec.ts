import path from "node:path";
import { mkdirSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const TAGS = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];
const DEMO_DIR = path.resolve(__dirname, "..", "..", "public", "demo");
const SHOTS = path.resolve(__dirname, "..", "..", "docs", "screenshots", "phase08");

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(results.violations.map((v) => `${label} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}

async function build(page: Page, id: string) {
  await page.goto("/projects/new");
  await page.waitForLoadState("networkidle");
  await page.getByTestId(`demo-build-${id}`).click();
  await expect(page.getByTestId(`demo-status-${id}`)).toContainText("Built:", { timeout: 120_000 });
}

async function shot(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name), fullPage: false });
}

async function request(page: Page) {
  await page.getByTestId("xv-field-Description").fill("Synthetic purchase");
  await page.getByTestId("xv-field-Cost Center").fill("CC-100");
  await page.getByTestId("xv-field-Amount").fill("750000");
  await page.getByTestId("xv-run").click();
  await expect(page.getByTestId("xv-result")).toBeVisible();
}
const approvals = (page: Page, side: "a" | "b") => page.getByTestId(`xv-side-${side}`).getByTestId("xv-approval-count");

test.describe("Phase 08: demo applications", () => {
  test.setTimeout(600_000);

  test("the gallery lists five labelled demos, each with downloadable source documents", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/projects/new");
    await expect(page.getByTestId("demo-gallery")).toBeVisible();
    for (const id of ["inventory", "leave", "transcripts", "procurement", "assets"]) {
      const card = page.getByTestId(`demo-card-${id}`);
      await expect(card).toBeVisible();
      await expect(card.getByTestId("preloaded-label")).toHaveText("Preloaded configuration");
      expect(await card.getByTestId(`demo-download-${id}`).count()).toBeGreaterThanOrEqual(3);
    }
    await expect(page.getByText("none can be opened")).toHaveCount(0);
    await axe(page, "gallery");
    await shot(page, "gallery-desktop.png");
  });

  test("the procurement demo is built by the engine, then a revised policy moves a 750,000 request to two approvals", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await build(page, "procurement");
    await expect(page.getByTestId("demo-status-procurement")).toContainText("PurchaseRequest");

    await test.step("the model, the rules and the workflow are present", async () => {
      await page.goto("/schema");
      await expect(page.locator("main h1")).toBeVisible();
      await page.goto("/rules");
      await expect(page.locator("main")).toContainText(/Approved\s*8/);
      await page.goto("/workflow");
      await expect(page.getByTestId("workflow-name")).toBeVisible();
      await shot(page, "procurement-workflow-desktop.png");
    });

    await test.step("publish version 1 and activate it", async () => {
      await page.goto("/publish");
      await page.getByTestId("publish-summary").fill("Policy v1, director above 500,000");
      await page.getByTestId("publish").click();
      await expect(page.getByTestId("publish-message")).toContainText("Published version 1");
      await page.getByTestId("version-row").first().getByTestId("activate").click();
      await expect(page.getByTestId("active-badge")).toBeVisible();
    });

    await test.step("import the second policy as a revision and review the change", async () => {
      await page.goto("/history");
      await page.waitForLoadState("networkidle");
      await page.getByTestId("revision-file").setInputFiles(path.join(DEMO_DIR, "procurement", "ProcurementPolicy-v2.pdf"));
      await expect(page.getByTestId("revision-match")).toBeVisible({ timeout: 60_000 });
      await expect(page.getByTestId("sync-doc")).toHaveCount(4);
      if ((await page.getByTestId("revision-match").getAttribute("data-match")) !== "match") {
        await page.getByTestId("revision-target").selectOption({ label: "ProcurementPolicy-v1.pdf (revision 1)" });
      }
      await page.getByTestId("store-revision").click();
      await expect(page.getByTestId("revision-message")).toContainText("Stored as revision 2");
      await page.getByTestId("review-revision").click();
      const change = page.locator('[data-testid="rule-change"][data-kind="changed"]');
      await expect(change).toHaveCount(1);
      await expect(change.getByTestId("rule-expression")).toContainText("500000");
      await expect(change.getByTestId("rule-expression")).toContainText("1000000");
      await shot(page, "procurement-revision-desktop.png");
      await change.getByTestId("accept-rule").check();
      await change.getByTestId("ack-critical").check();
    });

    await test.step("the real engine routes 750,000 differently under the two policies", async () => {
      await request(page);
      await expect(approvals(page, "a")).toHaveText("3");
      await expect(approvals(page, "b")).toHaveText("2");
      await shot(page, "procurement-750k-desktop.png");
    });
  });

  test("removing the demo projects leaves a project the person created", async ({ page }) => {
    await page.goto("/projects/new");
    await page.waitForLoadState("networkidle");
    await page.getByTestId("project-name").fill("My own project");
    await page.getByTestId("create-project").click();
    await expect(page).toHaveURL(/\/workspace/);
    await build(page, "assets");
    await page.getByTestId("demo-reset").click();
    await expect(page.getByTestId("demo-reset-message")).toContainText("Removed 1 demo project");
    await expect(page.getByTestId("demo-reset-message")).toContainText("Your own projects were not changed");
    await page.goto("/workspace");
    await expect(page.getByTestId("project-row").filter({ hasText: "My own project" })).toHaveCount(1);
    await expect(page.getByTestId("project-row").filter({ hasText: "IT asset maintenance" })).toHaveCount(0);
  });

  test("the gallery is accessible in both colour schemes and fits a phone", async ({ page }) => {
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto("/projects/new");
      await expect(page.getByTestId("demo-gallery")).toBeVisible();
      await axe(page, `${scheme} gallery`);
    }
    await page.emulateMedia({ colorScheme: "light" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/projects/new");
    await expect(page.getByTestId("demo-gallery")).toBeVisible();
    await noHorizontalScroll(page);
    await page.getByTestId("demo-gallery").scrollIntoViewIfNeeded();
    await shot(page, "gallery-mobile.png");
  });
});
