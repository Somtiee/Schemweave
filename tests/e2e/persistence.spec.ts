import { expect, test } from "@playwright/test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

test.describe("persistence, WeavePort and data deletion in a real browser", () => {
  test.setTimeout(60000);

  test("creates a project, keeps it across reloads, exports and re-imports a package, then deletes the workspace", async ({ page }) => {
    // Create.
    await page.goto("/projects/new");
    await page.getByTestId("project-name").fill("E2E Project");
    await page.getByTestId("create-project").click();
    await expect(page.getByTestId("active-project-name")).toHaveText("E2E Project");

    // Persisted across a full reload.
    await page.goto("/workspace");
    await page.reload();
    await expect(page.getByTestId("project-row")).toHaveCount(1);
    await expect(page.getByTestId("project-row")).toContainText("E2E Project");

    // Export the package through the page and read it back.
    await page.goto("/port");
    await expect(page.getByTestId("project-select")).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-project").click()]);
    const file = path.join(mkdtempSync(path.join(tmpdir(), "sw-e2e-")), "package.json");
    await download.saveAs(file);
    const pkg = JSON.parse(readFileSync(file, "utf8")) as { packageFormat: string; packageVersion: string; contentHash: string };
    expect(pkg.packageFormat).toBe("schemweave-package");
    expect(pkg.packageVersion).toBe("1.0.0");
    expect(pkg.contentHash).toMatch(/^[0-9a-f]{64}$/);

    // Import it: a new project appears and the existing one is unchanged.
    await page.getByTestId("import-file").setInputFiles(file);
    await expect(page.getByTestId("import-success")).toContainText("Imported as project");
    await page.goto("/workspace");
    await expect(page.getByTestId("project-row")).toHaveCount(2);

    // A tampered package is rejected with the hash code and nothing is added.
    const tampered = path.join(path.dirname(file), "tampered.json");
    const text = readFileSync(file, "utf8").replace(pkg.contentHash, "0".repeat(64));
    await page.goto("/port");
    await page.getByTestId("import-file").setInputFiles({ name: "tampered.json", mimeType: "application/json", buffer: Buffer.from(text) });
    await expect(page.getByTestId("issue-list")).toContainText("PACKAGE_HASH_MISMATCH");
    await page.goto("/workspace");
    await expect(page.getByTestId("project-row")).toHaveCount(2);
    void tampered;

    // Delete the workspace only after typing its name.
    await page.goto("/data");
    await expect(page.getByTestId("delete-count")).toContainText("removes");
    const deleteButton = page.getByTestId("delete-workspace");
    await expect(deleteButton).toBeDisabled();
    await page.getByTestId("confirm-name").fill("Default workspace");
    await expect(deleteButton).toBeEnabled();
    await deleteButton.click();
    await expect(page.getByTestId("delete-outcome")).toContainText(/Deleted \d+ records\./);
    await page.goto("/workspace");
    await expect(page.getByText("Create your first project")).toBeVisible();
  });
});
