import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

// Real synthetic fixtures, uploaded through the same file input a user drops files on.
const FIXTURES = path.resolve(__dirname, "..", "fixtures", "fusion");
const fixture = (name: string) => path.join(FIXTURES, name);

async function createProject(page: Page, name: string) {
  await page.goto("/projects/new");
  await page.getByTestId("project-name").fill(name);
  await page.getByTestId("create-project").click();
  await expect(page).toHaveURL(/\/workspace$/);
  await expect(page.getByTestId("active-project-name")).toHaveText(name);
}

const queueItem = (page: Page, fileName: string) =>
  page.locator('[data-testid="import-queue"] li').filter({ hasText: fileName });

const libraryRow = (page: Page, fileName: string) => page.getByTestId("library-row").filter({ hasText: fileName });

async function waitForBatch(page: Page) {
  await expect(page.locator('[data-testid="import-queue"] li[data-status="processing"], [data-testid="import-queue"] li[data-status="queued"]')).toHaveCount(0, {
    timeout: 150000,
  });
}

test.describe("WeaveFusion uploads in the browser", () => {
  test.setTimeout(240000);

  test("imports one document of each supported format, keeps them across reloads, and previews them as plain text", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await createProject(page, "Fusion formats");
    await page.goto("/import");

    const formats = [
      "inventory-stock.xlsx",
      "customers.csv",
      "purchasing-policy.pdf",
      "expense-policy.docx",
      "inventory.json",
      "procedures.txt",
      "policy.md",
    ];
    await page.getByTestId("file-input").setInputFiles(formats.map(fixture));
    await waitForBatch(page);
    for (const name of formats) await expect(queueItem(page, name)).toHaveAttribute("data-status", "stored");
    await expect(page.getByTestId("library-row")).toHaveCount(formats.length);

    await page.reload();
    await expect(page.getByTestId("library-row")).toHaveCount(formats.length);

    await libraryRow(page, "customers.csv").getByRole("button", { name: /Preview customers.csv/ }).click();
    const preview = page.getByTestId("document-preview");
    await expect(preview).toContainText("Acme, Inc.");
    await expect(preview).toContainText("Credit limit");
  });

  test("shows the warnings for a damaged, unsupported or oversized-looking upload and keeps valid files", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await createProject(page, "Fusion failures");
    await page.goto("/import");
    const files = ["malformed.json", "corrupted.pdf", "tool.zip", "disguised-as-workbook.xlsx", "scanned-page.pdf", "customers.csv"];
    await page.getByTestId("file-input").setInputFiles(files.map(fixture));
    await waitForBatch(page);

    await expect(queueItem(page, "malformed.json")).toHaveAttribute("data-status", "failed");
    await expect(queueItem(page, "corrupted.pdf")).toHaveAttribute("data-status", "failed");
    await expect(queueItem(page, "tool.zip")).toHaveAttribute("data-status", "failed");
    await expect(queueItem(page, "disguised-as-workbook.xlsx")).toHaveAttribute("data-status", "failed");
    await expect(queueItem(page, "scanned-page.pdf")).toHaveAttribute("data-status", "stored");
    await expect(queueItem(page, "scanned-page.pdf")).toContainText("SCANNED_PDF");
    await expect(queueItem(page, "customers.csv")).toHaveAttribute("data-status", "stored");
    await expect(page.getByTestId("library-row")).toHaveCount(2);
  });

  test("refuses a 21st file, stores a file only once, and keeps a revision as a second revision", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await createProject(page, "Fusion revisions");
    await page.goto("/import");

    const many = Array.from({ length: 21 }, (_, i) => ({
      name: `note-${String(i).padStart(2, "0")}.txt`,
      mimeType: "text/plain",
      buffer: Buffer.from(`Note ${i}: a short synthetic note.\n`),
    }));
    await page.getByTestId("file-input").setInputFiles(many);
    await waitForBatch(page);
    await expect(page.locator('[data-testid="import-queue"] li[data-status="stored"]')).toHaveCount(20);
    await expect(page.locator('[data-testid="import-queue"] li').filter({ hasText: "More than 20 files were selected" })).toHaveCount(1);

    await page.getByTestId("file-input").setInputFiles(fixture("customers.csv"));
    await waitForBatch(page);
    await expect(page.locator('[data-testid="import-queue"] li[data-status="stored"]').filter({ hasText: "customers.csv" })).toHaveCount(1);
    await page.getByTestId("file-input").setInputFiles(fixture("customers.csv"));
    await waitForBatch(page);
    await expect(page.locator('[data-testid="import-queue"] li[data-status="duplicate"]')).toHaveCount(1);

    const revisedText = readFileSync(fixture("customers.csv"), "utf8") + "Zed,Oslo,1.00,2026-01-01,yes\n";
    await libraryRow(page, "customers.csv").getByRole("button", { name: /Import a revised version of customers.csv/ }).click();
    await page.getByLabel("Choose a revised document").setInputFiles({ name: "customers.csv", mimeType: "text/csv", buffer: Buffer.from(revisedText) });
    await waitForBatch(page);
    await expect(libraryRow(page, "customers.csv")).toContainText("2");
    await expect(page.getByTestId("library-row")).toHaveCount(21);
  });

  test("renames, downloads a summary without document text, maps a table to an entity, and deletes", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await createProject(page, "Fusion actions");
    await page.goto("/import");
    await page.getByTestId("file-input").setInputFiles(fixture("customers.csv"));
    await waitForBatch(page);
    await expect(page.getByTestId("library-row")).toHaveCount(1);

    await libraryRow(page, "customers.csv").getByRole("button", { name: "Rename customers.csv" }).click();
    await page.getByLabel("File name").fill("Customer list.csv");
    await page.getByRole("button", { name: "Save name" }).click();
    await expect(libraryRow(page, "Customer list.csv")).toBeVisible();

    const download = page.waitForEvent("download");
    await libraryRow(page, "Customer list.csv").getByRole("button", { name: /Download the extraction summary/ }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe("Customer list.csv.summary.json");
    const summaryPath = await file.path();
    const summary = readFileSync(summaryPath as string, "utf8");
    expect(summary).toContain("schemweave.extraction-summary");
    expect(summary).not.toContain("Acme, Inc.");
    expect(summary).not.toContain("Lyon");

    await page.getByTestId("library-row").filter({ hasText: "Customer list.csv" }).getByRole("button", { name: /Preview Customer list.csv/ }).click();
    await page.getByRole("button", { name: "Map a table to an entity" }).click();
    await page.getByRole("radio", { name: "Use Customer as primary key" }).check();
    await page.getByRole("button", { name: "Create entity" }).click();
    await expect(page.getByRole("status").filter({ hasText: "was added to the draft" })).toBeVisible();

    await page.goto("/import");
    await libraryRow(page, "Customer list.csv").getByRole("button", { name: "Delete Customer list.csv" }).click();
    await libraryRow(page, "Customer list.csv").getByRole("button", { name: "Confirm delete" }).click();
    await expect(page.getByTestId("library-row")).toHaveCount(0);
  });

  test("shows document text as plain text and never runs it", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await createProject(page, "Fusion safety");
    await page.goto("/import");
    await page.getByTestId("file-input").setInputFiles(fixture("procedures.txt"));
    await waitForBatch(page);
    await libraryRow(page, "procedures.txt").getByRole("button", { name: /Preview procedures.txt/ }).click();
    const preview = page.getByTestId("document-preview");
    await expect(preview).toContainText("<script>alert('not executed')</script>");
    await expect(page.locator("script", { hasText: "not executed" })).toHaveCount(0);
  });
});
