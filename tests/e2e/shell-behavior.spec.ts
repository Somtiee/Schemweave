import { expect, test } from "@playwright/test";
import { APP_NAV_ITEMS } from "../../src/lib/nav";
import { PRIMARY_NAV } from "../../src/lib/routes";

test.describe("workspace shell", () => {
  test("shows the sidebar on desktop, collapses it, and remembers the choice after a reload", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/workspace");
    const sidebar = page.getByTestId("sidebar");
    await expect(sidebar).toBeVisible();
    await expect(sidebar).toHaveAttribute("data-collapsed", "false");
    await page.getByTestId("sidebar-toggle").click();
    await expect(sidebar).toHaveAttribute("data-collapsed", "true");
    await page.waitForTimeout(300);
    await page.reload();
    await expect(page.getByTestId("sidebar")).toHaveAttribute("data-collapsed", "true");
    await page.getByTestId("sidebar-toggle").click();
    await expect(page.getByTestId("sidebar")).toHaveAttribute("data-collapsed", "false");
    // Collapsed or not, every link keeps an accessible name.
    for (const item of APP_NAV_ITEMS) await expect(page.getByTestId("sidebar").getByRole("link", { name: new RegExp(item.label) }).first()).toBeAttached();
  });

  test("replaces the sidebar with a drawer and a bottom tab bar at 390px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/workspace");
    await expect(page.getByTestId("sidebar")).toBeHidden();
    await expect(page.getByTestId("bottom-tabs")).toBeVisible();
    const toggle = page.getByTestId("mobile-nav-toggle");
    await toggle.focus();
    await page.keyboard.press("Enter");
    const drawer = page.getByRole("dialog", { name: "Navigation" });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole("link")).toHaveCount(APP_NAV_ITEMS.length);
    for (const entry of PRIMARY_NAV) await expect(drawer.locator(`a[href="${entry.path}"]`)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
    await expect(toggle).toBeFocused();
    await page.getByTestId("bottom-more").click();
    await drawer.getByRole("link", { name: /Validation center/ }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Validation center");
    await expect(drawer).toBeHidden();
  });

  test("reaches every navigation link with Tab and shows a focus outline of at least 2px", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/workspace");
    await page.waitForLoadState("networkidle");
    await page.locator("body").click({ position: { x: 1, y: 1 } });
    const seen = new Set<string>();
    for (let i = 0; i < 90 && seen.size < APP_NAV_ITEMS.length; i++) {
      await page.keyboard.press("Tab");
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el) return null;
        const style = getComputedStyle(el);
        return { href: el.getAttribute("href"), outline: parseFloat(style.outlineWidth), style: style.outlineStyle, inNav: !!el.closest("[data-testid=primary-nav]") };
      });
      if (info?.inNav && info.href) {
        seen.add(info.href);
        expect(info.outline).toBeGreaterThanOrEqual(2);
        expect(info.style).not.toBe("none");
      }
    }
    expect([...seen].sort()).toEqual(APP_NAV_ITEMS.map((n) => n.path).sort());
  });

  test("shows the target route within 1,000 ms without a full page reload", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/workspace");
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => {
      (window as unknown as { __marker: number }).__marker = 7;
    });
    const started = Date.now();
    await page.getByTestId("sidebar").getByRole("link", { name: /Schema/ }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Schema designer", { timeout: 1000 });
    expect(Date.now() - started).toBeLessThan(1000);
    expect(await page.evaluate(() => (window as unknown as { __marker?: number }).__marker)).toBe(7);
  });

  test("opens the command palette with Ctrl+K and navigates with the keyboard", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/workspace");
    await page.waitForLoadState("networkidle");
    await page.keyboard.press("Control+K");
    const input = page.getByTestId("palette-input");
    await expect(input).toBeFocused();
    await input.fill("validation");
    await expect(page.getByRole("option")).toHaveCount(1);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/guard$/);
    await expect(page.getByTestId("palette-input")).toBeHidden();
    await page.getByTestId("open-palette").click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("palette-input")).toBeHidden();
    await expect(page.getByTestId("open-palette")).toBeFocused();
  });

  test("sets animation and transition durations to 0 ms with reduced motion and finishes the hero drawing", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const info = await page.evaluate(() => {
      const all = Array.from(document.querySelectorAll("button, a, li, div, path"));
      const durations = all.map((el) => {
        const s = getComputedStyle(el);
        return `${s.transitionDuration}|${s.animationDuration}`;
      });
      const thread = document.querySelector(".sw-thread") as SVGPathElement;
      return { durations, offset: parseFloat(getComputedStyle(thread).strokeDashoffset) };
    });
    expect(info.durations.length).toBeGreaterThan(5);
    for (const d of info.durations) for (const part of d.split("|")) expect(part.split(",").every((x) => parseFloat(x) === 0), d).toBe(true);
    expect(info.offset).toBe(0);
  });

  test("follows a system color-scheme change within 1 second when the theme is system", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    await page.getByTestId("theme-system").click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("html")).toHaveClass(/dark/, { timeout: 1000 });
    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("html")).not.toHaveClass(/dark/, { timeout: 1000 });
  });

  test("opens the public site menu as a dialog on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.getByTestId("site-menu-toggle").click();
    const dialog = page.getByRole("dialog", { name: "Site menu" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("link", { name: "Live demo" }).click();
    await expect(page).toHaveURL(/\/demo$/);
    await expect(dialog).toBeHidden();
  });
});
