import { expect, test, type Page } from "@playwright/test";

/**
 * Phase 08B: the redesigned pages must not scroll sideways on a phone. The first measurement
 * (docs/RESPONSIVE_VERIFICATION.md) found the workspace top bar 4 px too wide at 320 px and the demo
 * cards 36 px too wide; this keeps both fixed.
 */
async function overflow(page: Page): Promise<{ over: number; wide: string[] }> {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const inScroller = (el: HTMLElement) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const x = getComputedStyle(p).overflowX;
        if (x === "auto" || x === "scroll" || x === "hidden" || x === "clip") return true;
      }
      return false;
    };
    const wide = [...document.body.querySelectorAll<HTMLElement>("*")]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.right > width + 1 && r.width > 0 && getComputedStyle(el).position !== "fixed" && !inScroller(el);
      })
      .slice(0, 4)
      .map((el) => `${el.tagName.toLowerCase()}[${el.getAttribute("data-testid") ?? ""}] right=${Math.round(el.getBoundingClientRect().right)}`);
    return { over: Math.max(0, document.documentElement.scrollWidth - width), wide };
  });
}

test.describe("Phase 08B: redesigned pages fit a phone", () => {
  test.setTimeout(240_000);

  for (const width of [320, 390]) {
    test(`the landing page, demo page, new-project page and workspace fit ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      for (const route of ["/", "/demo", "/projects/new", "/workspace", "/import", "/schema"]) {
        await page.goto(route);
        await page.waitForLoadState("load");
        const m = await overflow(page);
        expect(m.over, `${route} at ${width}px: ${m.wide.join("; ")}`).toBeLessThanOrEqual(1);
        expect(m.wide, `${route} at ${width}px`).toEqual([]);
      }
    });
  }

  test("the landing page shows the new headline, nine formats and the product tabs, and the route comparator changes with the amount", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("From scattered documents to connected software.");
    await expect(page.getByTestId("formats").getByRole("listitem")).toHaveCount(9);
    const tabs = page.getByTestId("product-preview").getByRole("tab");
    await expect(tabs).toHaveCount(6);
    await tabs.nth(2).click();
    await expect(page.getByRole("tabpanel")).toContainText("Approvals as a graph that actually runs");
    const cmp = page.getByTestId("route-comparator");
    await cmp.scrollIntoViewIfNeeded();
    await expect(cmp.getByTestId("route-count-v1")).toHaveText("3 approvals");
    await expect(cmp.getByTestId("route-count-v2")).toHaveText("2 approvals");
    await cmp.getByTestId("route-range").fill("20000");
    await expect(cmp.getByTestId("route-count-v1")).toHaveText("1 approval");
    await expect(cmp.getByTestId("route-count-v2")).toHaveText("1 approval");
    await expect(cmp.getByTestId("route-summary")).toContainText("same approvals");
  });
});
