import { expect, test, type Page } from "@playwright/test";

async function createFromScratch(page: Page, name: string) {
  await page.goto("/projects/new");
  await page.getByTestId("project-name").fill(name);
  await page.getByTestId("create-project").click();
  await expect(page).toHaveURL(/\/workspace$/);
  await expect(page.getByTestId("active-project-name")).toHaveText(name);
}

test.describe("project management with real storage", () => {
  test.setTimeout(90000);

  test("guides a new visitor to create a first project and validates the name", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/workspace");
    await expect(page.getByText("Create your first project")).toBeVisible();
    await page.getByRole("link", { name: "Create a project" }).click();
    await expect(page).toHaveURL(/\/projects\/new$/);
    await page.getByTestId("create-project").click();
    await expect(page.getByRole("alert").filter({ hasText: "Enter a project name." })).toBeVisible();
    // The five examples are built by the demo gallery now, each labelled as a preloaded configuration, and none is called planned.
    await expect(page.getByTestId("demo-list").getByTestId("preloaded-label")).toHaveCount(5);
    await expect(page.getByTestId("demo-gallery").getByText("Planned")).toHaveCount(0);
    await createFromScratch(page, "Leave requests");
    await expect(page.getByTestId("stat-entities")).toHaveText("0");
  });

  test("creates, renames, duplicates and deletes projects, and keeps them across reloads", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await createFromScratch(page, "Alpha");

    // Rename.
    await page.getByRole("button", { name: "Rename Alpha" }).click();
    const input = page.getByTestId("rename-input");
    await input.fill("");
    await page.getByTestId("rename-save").click();
    await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("Enter a project name.");
    await input.fill("Alpha renamed");
    await page.getByTestId("rename-save").click();
    await expect(page.getByTestId("project-message")).toContainText("Renamed the project to Alpha renamed.");
    await expect(page.getByTestId("active-project-name")).toHaveText("Alpha renamed");

    // Duplicate.
    await page.getByRole("button", { name: "Duplicate Alpha renamed" }).click();
    await expect(page.getByTestId("project-row")).toHaveCount(2);
    await expect(page.getByTestId("project-row").filter({ hasText: "Alpha renamed copy" })).toHaveCount(1);

    // Survives a reload.
    await page.reload();
    await expect(page.getByTestId("project-row")).toHaveCount(2);
    await expect(page.getByTestId("active-project-name")).toHaveText("Alpha renamed");

    // Delete needs confirmation, and cancel keeps everything.
    await page.getByRole("button", { name: "Delete Alpha renamed copy" }).click();
    await expect(page.getByRole("dialog", { name: "Delete project" })).toContainText("cannot be undone");
    await page.getByTestId("delete-cancel").click();
    await expect(page.getByTestId("project-row")).toHaveCount(2);
    await page.getByRole("button", { name: "Delete Alpha renamed copy" }).click();
    await page.getByTestId("delete-confirm").click();
    await expect(page.getByTestId("project-message")).toContainText("Deleted Alpha renamed copy");
    await expect(page.getByTestId("project-row")).toHaveCount(1);
    await page.reload();
    await expect(page.getByTestId("project-row")).toHaveCount(1);
    await expect(page.getByTestId("project-row")).toContainText("Alpha renamed");
  });

  test("starts from the sample and shows its real schema, rules, workflow and validation", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/projects/new");
    await page.getByTestId("create-sample").click();
    await expect(page).toHaveURL(/\/workspace$/);
    await expect(page.getByTestId("active-project-name")).toHaveText("Inventory sample (synthetic)");
    await expect(page.getByTestId("stat-entities")).toHaveText("2");
    await expect(page.getByTestId("stat-workflows")).toHaveText("1");
    await expect(page.getByTestId("stat-errors")).toHaveText("0");

    await page.goto("/schema");
    await expect(page.getByTestId("schema-summary")).toContainText("2 entities");
    await page.getByRole("tab", { name: /Entities and fields/ }).click();
    await expect(page.getByTestId("entity-card")).toHaveCount(2);
    await expect(page.getByTestId("entity-card").filter({ hasText: "supplierId" })).toHaveCount(1);
    await expect(page.getByTestId("relationships")).toContainText("one-to-many");

    await page.goto("/rules");
    await page.getByRole("tab", { name: /Approved/ }).click();
    await expect(page.getByTestId("rule")).toHaveCount(1);
    await expect(page.getByTestId("rule-status")).toHaveText("approved");
    await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Return to candidate" })).toBeVisible();

    await page.goto("/workflow");
    await expect(page.getByTestId("workflow-name")).toHaveText("PurchaseOrderStatus");
    await expect(page.getByTestId("flow-canvas")).toBeVisible();
    await expect(page.getByTestId("flow-node")).toHaveCount(4);

    await page.goto("/guard");
    await expect(page.getByTestId("validation-status")).toHaveText("No errors");
    // Phase 05: the workflow analyzer finds that the sample's "Approved" state is not final and has no way out (a warning).
    await expect(page.locator('[data-testid="finding"][data-code="DEAD_END_STATE"]')).toHaveCount(1);

    await page.goto("/trace");
    await expect(page.getByTestId("trace-item").first()).toBeVisible();
    await page.getByTestId("trace-item").first().click();
    await expect(page.getByTestId("no-source")).toHaveText("no source recorded");
  });

  test("switches the active project from the switcher and remembers it", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await createFromScratch(page, "First");
    await createFromScratch(page, "Second");
    await page.getByTestId("project-switcher").click();
    await page.getByRole("dialog", { name: "Switch project" }).getByRole("button", { name: "First" }).click();
    await expect(page.getByTestId("project-switcher")).toContainText("First");
    await page.waitForTimeout(300);
    await page.reload();
    await expect(page.getByTestId("project-switcher")).toContainText("First");
    // The global search finds a project by name and opens it.
    await page.keyboard.press("Control+K");
    await page.getByTestId("palette-input").fill("second");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("project-switcher")).toContainText("Second");
    await expect(page).toHaveURL(/\/workspace$/);
  });

  test("uses stacked project cards with working actions on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await createFromScratch(page, "Phone project");
    await expect(page.getByTestId("project-cards")).toBeVisible();
    await expect(page.getByTestId("project-row")).toHaveCount(1);
    await expect(page.getByRole("table")).toBeHidden();
    await page.getByRole("button", { name: "Duplicate Phone project" }).click();
    await expect(page.getByTestId("project-item")).toHaveCount(2);
    const sizes = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    expect(sizes.scroll).toBe(sizes.client);
  });

  test("keeps a persisted sidebar preference and shows honest states for unbuilt modules", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/settings");
    await page.getByTestId("pref-sidebar").check();
    await expect(page.getByTestId("sidebar")).toHaveAttribute("data-collapsed", "true");
    await page.waitForTimeout(300);
    await page.reload();
    await expect(page.getByTestId("pref-sidebar")).toBeChecked();
    await page.goto("/analytics");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Analytics");
    await expect(page.getByText("Create your first project")).toBeVisible();
    await page.goto("/projects/new");
    await page.getByTestId("create-sample").click();
    await expect(page).toHaveURL(/\/workspace$/);
    await page.goto("/import");
    await expect(page.getByTestId("dropzone")).toContainText("Drop up to 20 files here");
    await expect(page.getByTestId("file-input")).toHaveCount(1);
    await expect(page.getByTestId("library-row")).toHaveCount(0);
  });
});
