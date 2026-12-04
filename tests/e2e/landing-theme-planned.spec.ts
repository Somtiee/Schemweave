import { expect, test } from "@playwright/test";

test.describe("landing, theme and planned route", () => {
  test.setTimeout(60000);

  test("shows the headline and tagline, applies and persists the dark theme, and labels an unfinished route", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("From scattered documents to connected software.");
    await expect(page.getByText("Weave your documents into software.", { exact: true }).first()).toBeVisible();
    await expect(page.getByTestId("storage-indicator")).toHaveText("Local browser storage");
    await expect(page.getByTestId("module-card")).toHaveCount(8);
    await expect(page.getByRole("link", { name: "Start Weaving" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Explore Live Demo" }).first()).toBeVisible();

    // Select dark without a full page reload: a window marker must survive.
    await page.evaluate(() => {
      (window as unknown as { __marker: number }).__marker = 42;
    });
    await page.getByTestId("theme-dark").click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    expect(await page.evaluate(() => (window as unknown as { __marker?: number }).__marker)).toBe(42);
    expect(await page.evaluate(() => window.localStorage.getItem("theme"))).toBe("dark");

    // Persisted after reload, and applied before scripts of the page ran their effects.
    await page.reload({ waitUntil: "domcontentloaded" });
    expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(true);
    expect(await page.evaluate(() => (window as unknown as { __marker?: number }).__marker)).toBeUndefined();

    // A route whose Feature_Matrix status is in-progress shows that status. No module is planned any more (Phase 06).
    await page.goto("/guard");
    await expect(page.getByTestId("status-label")).toHaveText("In progress");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Validation center");
    await expect(page.getByTestId("development-state")).toContainText("SW-GUARD-024");
  });

  test("falls back to the system theme when the stored value is invalid", async ({ page }) => {
    await page.addInitScript(() => window.localStorage.setItem("theme", "banana"));
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(true);
    expect(await page.evaluate(() => document.documentElement.classList.contains("banana"))).toBe(false);
    await expect(page.getByTestId("theme-system")).toHaveAttribute("aria-pressed", "true");
  });

  test("keeps sections honest: previews are labeled and the working engine runs", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("preview-label").first()).toBeVisible();
    await expect(page.getByTestId("product-preview")).toBeVisible();
    const sim = page.getByTestId("simulation-preview");
    await sim.scrollIntoViewIfNeeded();
    await sim.getByTestId("sim-event-approve").click();
    await expect(sim.getByTestId("sim-log")).toContainText("NO_ENABLED_TRANSITION");
    await sim.getByTestId("sim-event-submit").click();
    await sim.getByTestId("sim-event-approve").click();
    await expect(sim.getByTestId("sim-current-state")).toHaveText("Approved");
    await expect(sim.getByTestId("sim-audit-count")).toHaveText("1");
    const body = (await page.locator("body").innerText()).toLowerCase();
    for (const banned of ["testimonial", "trusted by", "soc 2", "iso 27001"]) expect(body).not.toContain(banned);
  });

  test("anchors in the header scroll to their sections", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "Privacy" }).click();
    await expect(page).toHaveURL(/#privacy$/);
    await expect(page.locator("#privacy")).toBeInViewport();
  });
});
