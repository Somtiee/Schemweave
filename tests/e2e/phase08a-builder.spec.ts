import { expect, test, type Page } from "@playwright/test";

/** Phase 08A: the studio page builder reaches the published application, and the local three-way merge. */

async function publish(page: Page, summary: string, count: number) {
  await page.goto("/publish");
  await page.getByTestId("publish-summary").fill(summary);
  await page.getByTestId("publish").click();
  await expect(page.getByTestId("publish-message")).toContainText(`Published version ${count}`);
  await expect(page.getByTestId("version-row")).toHaveCount(count);
}

test.describe("Phase 08A: page builder and merge", () => {
  test.setTimeout(600_000);

  test("a layout built by drag and drop changes the published application only after publication", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });

    await test.step("create the venue sample, generate and publish version 1", async () => {
      await page.goto("/projects/new");
      await page.getByTestId("create-sample-venues").click();
      await expect(page).toHaveURL(/\/workspace$/);
      await page.goto("/studio");
      await page.getByTestId("generate-app").click();
      await expect(page.getByTestId("app-config-state")).toContainText("saved in the draft");
      await publish(page, "Before the layout", 1);
      await page.getByTestId("activate").click();
      await expect(page.getByTestId("active-badge")).toBeVisible();
      await page.goto("/runtime");
      await expect(page.getByTestId("source-banner")).toContainText("Running published version 1 (active)");
      await expect(page.getByTestId("page-blocks")).toHaveCount(0);
    });

    await test.step("build the first page: start from its content, drag a text block in, edit, reorder, undo and redo", async () => {
      await page.goto("/studio");
      await page.getByRole("tab", { name: "Page layout" }).click();
      await expect(page.getByTestId("layout-state")).toContainText("Built-in view");
      await page.getByTestId("layout-seed").click();
      const canvas = page.getByTestId("layout-canvas");
      const before = await canvas.getByTestId("canvas-block").count();
      expect(before).toBeGreaterThan(1);
      // Real HTML5 drag events with one shared DataTransfer: dragstart on the palette, dragover and drop on the canvas.
      const transfer = await page.evaluateHandle(() => new DataTransfer());
      const source = page.locator('[data-testid="palette-block"][data-kind="text"]');
      const target = page.getByTestId("canvas-end");
      await target.scrollIntoViewIfNeeded();
      await source.dispatchEvent("dragstart", { dataTransfer: transfer });
      await target.dispatchEvent("dragenter", { dataTransfer: transfer });
      await target.dispatchEvent("dragover", { dataTransfer: transfer });
      await target.dispatchEvent("drop", { dataTransfer: transfer });
      await source.dispatchEvent("dragend", { dataTransfer: transfer });
      await expect(canvas.getByTestId("canvas-block")).toHaveCount(before + 1);
      await expect(canvas.getByTestId("canvas-block").last()).toHaveAttribute("data-kind", "text");
      await expect(page.getByTestId("block-inspector")).toHaveAttribute("data-kind", "text");
      await page.getByTestId("block-text").fill("Welcome to the front desk");
      // Keyboard reorder: the handle moves the block up with the arrow key.
      await canvas.getByTestId("canvas-block").last().getByTestId("block-handle").focus();
      await page.keyboard.press("ArrowUp");
      await expect(canvas.getByTestId("canvas-block").nth(before - 1)).toHaveAttribute("data-kind", "text");
      await page.getByTestId("layout-undo").click();
      await expect(canvas.getByTestId("canvas-block").last()).toHaveAttribute("data-kind", "text");
      await page.getByTestId("layout-redo").click();
      await expect(canvas.getByTestId("canvas-block").nth(before - 1)).toHaveAttribute("data-kind", "text");
      await page.getByTestId("layout-device-mobile").click();
      await expect(canvas).toHaveAttribute("data-device", "mobile");
      await page.getByTestId("layout-save").click();
      await expect(page.getByTestId("studio-message")).toContainText("Saved the layout");
      await expect(page.getByTestId("layout-state")).toContainText("Custom layout");
    });

    await test.step("the active version is unchanged until the draft is published", async () => {
      await page.goto("/runtime");
      await expect(page.getByTestId("source-banner")).toContainText("Running published version 1 (active)");
      await expect(page.getByTestId("app-main")).not.toContainText("Welcome to the front desk");
      await page.goto("/runtime?source=draft");
      await expect(page.getByTestId("page-blocks")).toContainText("Welcome to the front desk");
    });

    await test.step("publish version 2: its runtime shows the built layout", async () => {
      await publish(page, "Front desk layout", 2);
      await page.goto("/runtime?version=2");
      await expect(page.getByTestId("page-blocks")).toBeVisible();
      await expect(page.locator('[data-testid="page-block"][data-kind="text"]')).toContainText("Welcome to the front desk");
      await expect(page.locator('[data-testid="page-block"][data-kind="metric"]').first()).toBeVisible();
    });

    await test.step("local merge: version 2 merged into the draft that started from version 1, then cancelled", async () => {
      await page.goto("/history");
      await page.getByRole("tab", { name: "Merge" }).click();
      await expect(page.getByTestId("merge-scope")).toContainText("not real-time editing");
      await page.getByTestId("merge-base").selectOption({ label: "Version 1 (active)" });
      await page.getByTestId("merge-incoming").selectOption({ label: "Version 2" });
      await expect(page.getByTestId("merge-no-conflicts")).toBeVisible();
      await page.getByTestId("cancel-merge").click();
      await expect(page.getByTestId("merge-result")).toContainText("Nothing was changed");
    });
  });
});
