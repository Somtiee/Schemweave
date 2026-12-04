import { mkdirSync } from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const TAGS = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];
const STEPS = 11;
const SHOTS = path.resolve(__dirname, "..", "..", "docs", "screenshots", "phase08");

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(results.violations.map((v) => `${label} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}
async function shot(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name) });
}
const progress = (page: Page, step: number) => expect(page.getByTestId("tour-progress")).toHaveText(`Step ${step} of ${STEPS}`);

test.describe("Phase 08: the guided tour", () => {
  test.setTimeout(240_000);

  test("never opens by itself, can be started, followed across pages, skipped, restarted and finished", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });

    await test.step("a first visit shows an invitation and no tour", async () => {
      await page.goto("/projects/new");
      await expect(page.getByTestId("tour-invite")).toHaveAttribute("data-status", "new");
      await expect(page.getByTestId("tour-card")).toHaveCount(0);
      await expect(page.getByTestId("tour-start")).toHaveText("Start the guided tour");
    });

    await test.step("starting opens step 1, and the steps move forward and back", async () => {
      await page.getByTestId("tour-start").click();
      await expect(page.getByTestId("tour-card")).toBeVisible();
      await progress(page, 1);
      await shot(page, "tour-desktop.png");
      await expect(page.getByTestId("tour-title")).toHaveText("Look around without signing in");
      await expect(page.getByTestId("tour-back")).toBeDisabled();
      await expect(page.getByTestId("tour-here")).toBeVisible();
      await page.getByTestId("tour-next").click();
      await progress(page, 2);
      await page.getByTestId("tour-back").click();
      await progress(page, 1);
      await page.getByTestId("tour-next").click();
      await page.getByTestId("tour-next").click();
      await progress(page, 3);
      await expect(page.getByTestId("tour-title")).toHaveText("Inspect the source documents");
    });

    await test.step("a step links to its page, the tour stays open there, and a reload keeps the step", async () => {
      await page.getByTestId("tour-open").click();
      await expect(page).toHaveURL(/\/import$/);
      await progress(page, 3);
      await expect(page.getByTestId("tour-here")).toBeVisible();
      await page.reload();
      await progress(page, 3);
    });

    await test.step("skipping closes it, a reload keeps it closed, and the invitation offers a restart from step 1", async () => {
      await page.getByTestId("tour-skip").click();
      await expect(page.getByTestId("tour-card")).toHaveCount(0);
      await page.reload();
      await expect(page.getByTestId("tour-card")).toHaveCount(0);
      await page.goto("/projects/new");
      await expect(page.getByTestId("tour-invite")).toHaveAttribute("data-status", "skipped");
      await expect(page.getByTestId("tour-start")).toHaveText("Restart the guided tour");
      await page.getByTestId("tour-start").click();
      await progress(page, 1);
    });

    await test.step("the close button skips too", async () => {
      await page.getByTestId("tour-close").click();
      await expect(page.getByTestId("tour-card")).toHaveCount(0);
    });

    await test.step("the settings page restarts it, and walking every step finishes it", async () => {
      await page.goto("/settings");
      await page.getByTestId("tour-start").click();
      await progress(page, 1);
      for (let i = 2; i <= STEPS; i++) {
        await page.getByTestId("tour-next").click();
        await progress(page, i);
      }
      await expect(page.getByTestId("tour-next")).toHaveText("Finish");
      await page.getByTestId("tour-next").click();
      await expect(page.getByTestId("tour-card")).toHaveCount(0);
      await page.goto("/projects/new");
      await expect(page.getByTestId("tour-invite")).toHaveAttribute("data-status", "finished");
      await expect(page.getByTestId("tour-invite")).toContainText("You finished the tour");
    });

    await test.step("a damaged saved state is treated as never started", async () => {
      await page.evaluate(() => window.localStorage.setItem("schemweave:tour:v1", "{broken"));
      await page.reload();
      await expect(page.getByTestId("tour-card")).toHaveCount(0);
      await expect(page.getByTestId("tour-invite")).toHaveAttribute("data-status", "new");
    });
  });

  test("the open tour is accessible in light and dark, and fits a phone without hiding the bottom tabs", async ({ page }) => {
    await page.goto("/projects/new");
    await page.waitForLoadState("networkidle");
    await page.getByTestId("tour-start").click();
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await expect(page.getByTestId("tour-card")).toBeVisible();
      await axe(page, `${scheme} tour`);
    }
    await page.emulateMedia({ colorScheme: "light" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/projects/new");
    await expect(page.getByTestId("tour-card")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    const card = await page.getByTestId("tour-card").boundingBox();
    const tabs = await page.getByTestId("bottom-tabs").boundingBox();
    expect(card && tabs && card.y + card.height <= tabs.y + 1, "the card must sit above the bottom tabs").toBe(true);
    await expect(page.getByTestId("tour-skip")).toBeVisible();
    await shot(page, "tour-mobile.png");
  });
});
