import { mkdirSync } from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const TAGS = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];
const DIR = path.resolve(__dirname, "..", "fixtures", "phase08", "unseen");
const FILES = ["Equipment.csv", "LoanPolicy.pdf", "LoanForm.docx"].map((f) => path.join(DIR, f));

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(results.violations.map((v) => `${label} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

async function chooseRole(page: Page, pattern: RegExp) {
  const select = page.getByTestId("acting-role");
  const options = await select.locator("option").allTextContents();
  const found = options.find((o) => pattern.test(o));
  expect(found, `a role matching ${pattern} among ${JSON.stringify(options)}`).toBeDefined();
  await select.selectOption({ label: found as string });
}

async function nav(page: Page, title: string) {
  if (await page.getByTestId("app-menu-toggle").isVisible()) {
    if ((await page.getByTestId("app-menu-toggle").getAttribute("aria-expanded")) !== "true") await page.getByTestId("app-menu-toggle").click();
  }
  await page.getByTestId("app-nav").getByRole("link", { name: title, exact: true }).click();
}

async function setField(page: Page, name: string, value: string) {
  const field = page.getByTestId(`field-${name}`);
  const tag = await field.evaluate((el) => el.tagName.toLowerCase());
  if (tag === "select") await field.selectOption(value);
  else await field.fill(value);
}

test.describe("Phase 08: an application built from a person's own documents", () => {
  test.setTimeout(600_000);

  test("three files nobody has seen become a published application that routes a request to approval", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });

    await test.step("the engine reads the files and shows what it found before anything is saved", async () => {
      await page.goto("/projects/new");
      await page.waitForLoadState("networkidle");
      await expect(page.getByTestId("own-builder")).toBeVisible();
      await page.getByTestId("own-name").fill("Library loans (synthetic)");
      await page.getByTestId("own-files").setInputFiles(FILES);
      await expect(page.getByTestId("own-file-list").getByRole("listitem")).toHaveCount(3);
      await page.getByTestId("own-read").click();
      await expect(page.getByTestId("own-preview")).toBeVisible({ timeout: 120_000 });
      await expect(page.getByTestId("own-report")).toContainText("Documents: 3");
      await expect(page.getByTestId("own-report")).toContainText("Equipment");
      await expect(page.getByTestId("own-report")).toContainText("Loan");
      await page.getByTestId("own-preview").scrollIntoViewIfNeeded();
      mkdirSync(path.resolve(__dirname, "..", "..", "docs", "screenshots", "phase08"), { recursive: true });
      await page.screenshot({ path: path.resolve(__dirname, "..", "..", "docs", "screenshots", "phase08", "own-documents-preview-desktop.png") });
      await page.goto("/workspace");
      await expect(page.getByText("Library loans (synthetic)")).toHaveCount(0);
    });

    await test.step("creating saves the project, with a workflow for loans and the rules approved on request", async () => {
      await page.goto("/projects/new");
      await page.waitForLoadState("networkidle");
      await page.getByTestId("own-name").fill("Library loans (synthetic)");
      await page.getByTestId("own-files").setInputFiles(FILES);
      await page.getByTestId("own-read").click();
      await expect(page.getByTestId("own-preview")).toBeVisible({ timeout: 120_000 });
      await page.getByTestId("own-workflow-entity").selectOption("Loan");
      await page.getByTestId("own-approve").check();
      await page.getByTestId("own-create").click();
      await expect(page.getByTestId("own-created")).toBeVisible({ timeout: 120_000 });
      await expect(page.getByTestId("own-created")).toContainText("Library loans (synthetic)");
      await expect(page.getByTestId("own-created")).toContainText("starting record");
    });

    await test.step("the documents and the model are all there to review", async () => {
      await page.goto("/import");
      await expect(page.getByText("LoanPolicy.pdf").first()).toBeVisible();
      await page.goto("/schema");
      await expect(page.locator("main h1")).toBeVisible();
      await page.goto("/workflow");
      await expect(page.getByTestId("workflow-name")).toBeVisible();
      await page.goto("/rules");
      await expect(page.locator("main")).toContainText(/Approved\s*[1-9]/);
    });

    await test.step("the demo reset cannot remove a project built from your own documents", async () => {
      await page.goto("/projects/new");
      await page.waitForLoadState("networkidle");
      await page.getByTestId("demo-reset").click();
      await expect(page.getByTestId("demo-reset-message")).toContainText("There are no demo projects to remove");
      await page.goto("/workspace");
      await expect(page.getByTestId("project-row").filter({ hasText: "Library loans (synthetic)" })).toHaveCount(1);
    });

    await test.step("it is published and activated", async () => {
      await page.goto("/publish");
      await page.getByTestId("publish-summary").fill("First version from my documents");
      await page.getByTestId("publish").click();
      await expect(page.getByTestId("publish-message")).toContainText("Published version 1");
      await page.getByTestId("version-row").first().getByTestId("activate").click();
      await expect(page.getByTestId("active-badge")).toBeVisible();
    });

    await test.step("in the generated application, a loan request goes to the librarian and is approved", async () => {
      await page.goto("/runtime");
      await expect(page.getByTestId("app-name")).toHaveText("Library loans (synthetic)");
      await expect(page.getByTestId("source-banner")).toContainText("Running published version 1 (active)");
      // A loan is submitted by the requester. The application refuses it from any other role and says which one is expected.
      await chooseRole(page, /requester/i);
      await nav(page, "Loan");
      await page.getByTestId("new-record").click();
      await setField(page, "Loan Number", "LN-100");
      await setField(page, "Equipment Code", "EQ-01");
      await setField(page, "Loan Period", "2");
      await setField(page, "Borrower", "Borrower Z");
      await page.getByTestId("form-submit").click();
      await expect(page.getByTestId("record-detail")).toBeVisible();
      await expect(page.getByTestId("workflow-status")).toHaveText("active");
      await expect(page.getByTestId("workflow-state")).not.toHaveText("Completed");

      await chooseRole(page, /librarian/i);
      await nav(page, "Approvals");
      await expect(page.getByTestId("approval-item")).toHaveCount(1);
      await page.getByTestId("approval-item").first().getByTestId("event-approve").click();
      await expect(page.getByTestId("app-flash")).toContainText("Approve done");
      await expect(page.getByTestId("queue-empty")).toBeVisible();
    });

    await test.step("the interface of the builder and of the application has no accessibility violations", async () => {
      await axe(page, "own runtime");
      await page.goto("/projects/new");
      await expect(page.getByTestId("own-builder")).toBeVisible();
      await axe(page, "own builder");
    });
  });

  test("a file the engine cannot read is refused with its name, and nothing is saved", async ({ page }) => {
    await page.goto("/projects/new");
    await page.waitForLoadState("networkidle");
    await page.getByTestId("own-files").setInputFiles({ name: "broken.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("this is not a spreadsheet") });
    await page.getByTestId("own-read").click();
    await expect(page.getByTestId("own-refused")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("own-refused")).toContainText("broken.xlsx");
    await expect(page.getByTestId("own-create")).toHaveCount(0);
    await page.goto("/workspace");
    await expect(page.getByTestId("project-row")).toHaveCount(0);
  });

  test("an empty name and an empty selection are refused before anything is read", async ({ page }) => {
    await page.goto("/projects/new");
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("own-read")).toBeDisabled();
    await page.getByTestId("own-files").setInputFiles(FILES[0] as string);
    await page.getByTestId("own-name").fill("   ");
    await page.getByTestId("own-read").click();
    await expect(page.getByTestId("own-problem")).toContainText("Enter a project name");
    await expect(page.getByTestId("own-preview")).toHaveCount(0);
  });
});
