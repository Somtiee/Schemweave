import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const ROOT = path.resolve(__dirname, "..", "..");
const LEGACY = path.join(ROOT, "tests", "fixtures", "phase08a", "legacy");
const OCR = path.join(ROOT, "tests", "fixtures", "phase08a", "ocr");

async function createProject(page: Page, name: string) {
  await page.goto("/projects/new");
  await page.waitForLoadState("networkidle");
  await page.getByTestId("project-name").fill(name);
  await page.getByTestId("create-project").click();
  await expect(page).toHaveURL(/\/workspace$/);
}
const queueItem = (page: Page, fileName: string) => page.locator('[data-testid="import-queue"] li').filter({ hasText: fileName });

/** Fires real dragenter, dragover and drop events with a DataTransfer that holds the files, as a drag from the desktop does. */
async function dropFiles(page: Page, files: Array<{ name: string; path: string; type: string }>) {
  const payload = files.map((f) => ({ name: f.name, type: f.type, data: readFileSync(f.path).toString("base64") }));
  const handle = await page.evaluateHandle((list) => {
    const dt = new DataTransfer();
    for (const f of list) {
      const bin = atob(f.data);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      dt.items.add(new File([bytes], f.name, { type: f.type }));
    }
    return dt;
  }, payload);
  const zone = page.getByTestId("dropzone");
  await zone.dispatchEvent("dragenter", { dataTransfer: handle });
  await zone.dispatchEvent("dragover", { dataTransfer: handle });
  await expect(zone).toHaveAttribute("data-drag", "files");
  await expect(page.getByTestId("dropzone-title")).toContainText(`Release to import ${files.length} file`);
  await zone.dispatchEvent("drop", { dataTransfer: handle });
}

test.describe("Phase 08A: documents in the browser", () => {
  test.setTimeout(600_000);

  test("drag-and-drop imports real .xls and .doc files and a scanned PDF, OCR reads the scan, and search finds it", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await createProject(page, "Phase 08A documents");
    await page.goto("/import");
    await page.waitForLoadState("networkidle");

    await test.step("a drop of three files fills the queue and each is parsed by the real pipeline", async () => {
      await dropFiles(page, [
        { name: "Inventory97.xls", path: path.join(LEGACY, "Inventory97.xls"), type: "application/vnd.ms-excel" },
        { name: "Requests97.doc", path: path.join(LEGACY, "Requests97.doc"), type: "application/msword" },
        { name: "ScannedPolicy.pdf", path: path.join(OCR, "ScannedPolicy.pdf"), type: "application/pdf" },
      ]);
      for (const f of ["Inventory97.xls", "Requests97.doc", "ScannedPolicy.pdf"]) await expect(queueItem(page, f)).toHaveAttribute("data-status", "stored", { timeout: 120_000 });
      await expect(page.getByTestId("library-row")).toHaveCount(3);
    });

    await test.step("a drag without files is shown as such and imports nothing", async () => {
      const zone = page.getByTestId("dropzone");
      const empty = await page.evaluateHandle(() => {
        const dt = new DataTransfer();
        dt.setData("text/plain", "just some text");
        return dt;
      });
      await zone.dispatchEvent("dragenter", { dataTransfer: empty });
      await expect(zone).toHaveAttribute("data-drag", "nothing");
      await zone.dispatchEvent("drop", { dataTransfer: empty });
      await expect(page.getByTestId("library-row")).toHaveCount(3);
    });

    await test.step("the scanned PDF is recognized in the browser with the self-hosted engine, reviewed and stored", async () => {
      await page.getByTestId("library-row").filter({ hasText: "ScannedPolicy.pdf" }).getByRole("button", { name: /Preview ScannedPolicy.pdf/ }).click();
      await expect(page.getByTestId("ocr-panel")).toBeVisible();
      await expect(page.getByTestId("ocr-asset-note")).toContainText("from this site");
      const outside: string[] = [];
      page.on("request", (r) => {
        if (!r.url().startsWith("http://localhost:3100")) outside.push(r.url());
      });
      await page.getByTestId("ocr-start").click();
      await expect(page.getByTestId("ocr-review")).toBeVisible({ timeout: 240_000 });
      await expect(page.getByTestId("ocr-line-text").first()).toBeVisible();
      const texts = await page.getByTestId("ocr-line-text").evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value).join("\n"));
      expect(texts).toContain("Travel claims above 2,000 require finance approval.");
      expect(Number(await page.getByTestId("ocr-mean").first().textContent())).toBeGreaterThan(80);
      await expect(page.getByTestId("ocr-page-image").locator("canvas")).toBeVisible();
      await page.getByTestId("ocr-apply").click();
      await expect(page.getByTestId("ocr-summary")).toContainText("recognized by Tesseract");
      await expect(page.getByTestId("document-preview")).toContainText("finance approval");
      expect(outside, "every OCR request stays on this site").toEqual([]);
    });

    await test.step("search finds the spreadsheet cell, the Word table and the recognized text, and opens the cell", async () => {
      await page.goto("/explorer");
      await page.getByTestId("search-input").fill("ITM-104");
      await expect(page.getByTestId("search-count")).toContainText("in 2 documents");
      await page.getByTestId("search-input").fill('"finance approval"');
      await expect(page.getByTestId("search-hit").first()).toContainText("ScannedPolicy.pdf");
      await page.getByTestId("search-hit").first().click();
      await expect(page.getByTestId("ocr-label").first()).toContainText("recognized by OCR");
      await page.getByTestId("search-input").fill("Synthetic lamp");
      await page.getByTestId("search-input").press("Enter");
      await expect(page.getByTestId("highlight-status")).toHaveAttribute("data-kind", "exact");
      await expect(page.getByTestId("highlighted-cell")).toHaveText("Synthetic lamp");
    });
  });

  test("a bundle protected with a password opens in a clean browser profile only with the right password", async ({ page, browser }) => {
    const dir = mkdtempSync(path.join(tmpdir(), "sw-enc-"));
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/projects/new");
    await page.waitForLoadState("networkidle");
    await page.getByTestId("demo-build-procurement").click();
    await expect(page.getByTestId("demo-status-procurement")).toContainText("Built:", { timeout: 180_000 });
    await page.goto("/port");
    await page.getByTestId("bundle-entity-DepartmentBudget").check();
    await page.getByTestId("bundle-confirm-sensitive").check();
    await page.getByTestId("bundle-protect-toggle").check();
    await page.getByTestId("bundle-password").fill("short");
    await expect(page.getByTestId("export-bundle")).toBeDisabled();
    await expect(page.getByTestId("bundle-password-advice")).toContainText("at least 12");
    await page.getByTestId("bundle-password").fill("four unrelated words here");
    await page.getByTestId("bundle-password-again").fill("four unrelated words her");
    await expect(page.getByTestId("export-bundle")).toBeDisabled();
    await page.getByTestId("bundle-password-again").fill("four unrelated words here");
    await expect(page.getByTestId("bundle-password-warning")).toContainText("cannot be opened by anyone");
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-bundle").click()]);
    const file = path.join(dir, download.suggestedFilename());
    await download.saveAs(file);
    expect(file.endsWith(".swenc")).toBe(true);
    const bytes = readFileSync(file);
    expect(bytes.includes(Buffer.from("CC-100"))).toBe(false);
    expect(bytes.includes(Buffer.from("Procurement"))).toBe(false);

    const clean = await browser.newContext();
    const other = await clean.newPage();
    await other.goto("/port");
    await other.waitForLoadState("networkidle");
    await other.getByTestId("import-file").setInputFiles(file);
    await expect(other.getByTestId("bundle-unlock")).toBeVisible();
    await other.getByTestId("bundle-unlock-password").fill("wrong password entirely");
    await other.getByTestId("bundle-unlock-submit").click();
    await expect(other.getByTestId("issue-list")).toContainText("BUNDLE_DECRYPTION_FAILED", { timeout: 60_000 });
    await other.getByTestId("bundle-unlock-password").fill("four unrelated words here");
    await other.getByTestId("bundle-unlock-submit").click();
    await expect(other.getByTestId("bundle-includes")).toContainText("Records: 6", { timeout: 60_000 });
    await other.getByTestId("confirm-bundle-import").click();
    await expect(other.getByTestId("import-success")).toContainText("6 records");
    await clean.close();
  });
});
