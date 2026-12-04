import path from "node:path";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { exportBundle, importBundle, type BundleRecord } from "../../src/core/port/bundle";
import { createZip } from "../../src/core/port/zipio";
import { sha256Hex } from "../../src/core/weavespec/hash";
import { budgets, flagship } from "../core/phase05/support";

const TAGS = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];
const PHASE05 = path.resolve(__dirname, "..", "fixtures", "phase05");
const PHASE07 = path.resolve(__dirname, "..", "fixtures", "phase07");
const POLICY = "procurement-approval-policy.md";
const AT = "2026-03-12T08:00:00.000Z";

async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(results.violations.map((v) => `${label} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}
async function noHorizontalScroll(page: Page) {
  const { overflow, wide } = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const scrolls = (el: HTMLElement) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const x = getComputedStyle(p).overflowX;
        if (x === "auto" || x === "scroll" || x === "hidden") return true;
      }
      return false;
    };
    const wide = [...document.body.querySelectorAll<HTMLElement>("*")]
      .filter((el) => el.getBoundingClientRect().right > width + 1 && el.getBoundingClientRect().width > 0 && !scrolls(el))
      .slice(0, 6)
      .map((el) => `${el.tagName.toLowerCase()}[${el.getAttribute("data-testid") ?? el.className.toString().slice(0, 40)}] right=${Math.round(el.getBoundingClientRect().right)}`);
    return { overflow: document.documentElement.scrollWidth - width, wide };
  });
  expect(overflow, `elements wider than the screen: ${wide.join("; ")}`).toBeLessThanOrEqual(1);
}
const tab = (page: Page, name: string) => page.getByRole("tab", { name }).click();

/** The synthetic procurement project as a bundle with its records and its documents, built outside the browser. */
async function procurementBundle(dir: string): Promise<string> {
  const f = await flagship();
  const real = new Map<string, string>();
  for (const d of f.doc.importedDocuments) real.set(d.id, await sha256Hex(new Uint8Array(readFileSync(path.join(PHASE05, d.fileName)))));
  const doc = { ...f.doc, importedDocuments: f.doc.importedDocuments.map((d) => ({ ...d, contentHash: real.get(d.id) as string })), documentRevisions: f.doc.documentRevisions.map((r) => ({ ...r, contentHash: real.get(r.importedDocumentId) as string })) };
  const records: BundleRecord[] = (budgets(f.budgetEntityId)[f.budgetEntityId] ?? []).map((r, i) => ({ id: `b-${i}`, entityId: f.budgetEntityId, fields: { "Cost Center": r["Cost Center"] as string, Department: r.Department as string, Remaining: r.Remaining as string }, createdAt: `2026-03-0${i + 1}T09:00:00.000Z` }));
  const sources = doc.documentRevisions.map((rev) => {
    const meta = doc.importedDocuments.find((d) => d.id === rev.importedDocumentId)!;
    return { revisionId: rev.id, importedDocumentId: meta.id, fileName: meta.fileName, fileType: meta.fileType, bytes: new Uint8Array(readFileSync(path.join(PHASE05, meta.fileName))) };
  });
  const out = await exportBundle({ doc, records, sources }, { createdAt: AT, recordEntityIds: [f.budgetEntityId], includeSourceDocuments: true, confirmSensitive: true });
  if (!out.ok) throw new Error(`bundle: ${JSON.stringify(out.issues)}`);
  const file = path.join(dir, "procurement.weavebundle.zip");
  writeFileSync(file, out.bytes);
  return file;
}

async function request(page: Page) {
  await page.getByTestId("xv-field-Description").fill("Synthetic purchase");
  await page.getByTestId("xv-field-Cost Center").fill("CC-100");
  await page.getByTestId("xv-field-Amount").fill("750000");
  await page.getByTestId("xv-run").click();
  await expect(page.getByTestId("xv-result")).toBeVisible();
}
const approvals = (page: Page, side: "a" | "b") => page.getByTestId(`xv-side-${side}`).getByTestId("xv-approval-count");

test.describe("Phase 07: document evolution, validation and portability", () => {
  test.setTimeout(900_000);

  test("a revised policy is reviewed and approved, simulated, published, rolled back and carried to a clean workspace", async ({ page }) => {
    const dir = mkdtempSync(path.join(tmpdir(), "sw-p7-"));
    const bundleFile = await procurementBundle(dir);
    await page.setViewportSize({ width: 1440, height: 1000 });

    await test.step("import the synthetic procurement project from a bundle, with its records and its documents", async () => {
      await page.goto("/port");
      await page.getByTestId("import-file").setInputFiles(bundleFile);
      // The four original documents are read again in workers before the preview; since Phase 08A the import worker
      // also carries the .xls/.doc readers, so allow up to the per-file limit rather than the default five seconds.
      await expect(page.getByTestId("bundle-preview")).toBeVisible({ timeout: 60_000 });
      await expect(page.getByTestId("bundle-includes")).toContainText("Records: 6");
      await expect(page.getByTestId("bundle-includes")).toContainText("Original documents: 4");
      await page.getByTestId("confirm-bundle-import").click();
      await expect(page.getByTestId("import-success")).toContainText("Imported as project Procurement 05: 6 records and 4 original documents restored.");
    });

    await test.step("the readiness center says the model is ready, in ten categories, and publication follows", async () => {
      await page.goto("/guard");
      await expect(page.getByTestId("readiness-status")).toHaveText("Ready to publish");
      await expect(page.getByTestId("readiness-category")).toHaveCount(10);
      await page.goto("/publish");
      await page.getByTestId("publish-summary").fill("Procurement policy, director above 500,000");
      await page.getByTestId("publish").click();
      await expect(page.getByTestId("publish-message")).toContainText("Published version 1");
      await page.getByTestId("version-row").first().getByTestId("activate").click();
      await expect(page.getByTestId("active-badge")).toBeVisible();
    });

    await test.step("the same file is a duplicate, and a renamed revision is matched by hand", async () => {
      await page.goto("/history");
      await expect(page.getByTestId("sync-doc")).toHaveCount(4);
      await expect(page.locator('[data-testid="sync-doc"][data-pending="yes"]')).toHaveCount(0);
      await page.getByTestId("revision-file").setInputFiles(path.join(PHASE05, POLICY));
      await expect(page.getByTestId("revision-duplicate")).toContainText("already stored");
      await expect(page.getByTestId("store-revision")).toHaveCount(0);

      await page.getByTestId("revision-file").setInputFiles({ name: "approval-rules-final.md", mimeType: "text/markdown", buffer: readFileSync(path.join(PHASE07, POLICY)) });
      await expect(page.getByTestId("revision-match")).toHaveAttribute("data-match", "uncertain");
      await expect(page.getByTestId("store-revision")).toBeDisabled();
      await page.getByTestId("revision-target").selectOption({ label: `${POLICY} (revision 1)` });
      await expect(page.getByTestId("revision-preview")).toContainText("2 statements changed");
      await page.getByTestId("store-revision").click();
      await expect(page.getByTestId("revision-message")).toContainText(`Stored as revision 2 of ${POLICY}`);
      await expect(page.locator('[data-testid="sync-doc"][data-pending="yes"]')).toHaveCount(1);
      await page.getByTestId("review-revision").click();
    });

    await test.step("the change inspector shows the old and the new statement, the rule and the steps it reaches", async () => {
      await expect(page.getByTestId("change-inspector")).toBeVisible();
      await expect(page.getByTestId("inspector-summary")).toContainText("Revision 1 (in the model) against revision 2");
      await expect(page.getByTestId("diff-counts")).toContainText("2 changed");
      await expect(page.getByTestId("seg-removed").first()).toContainText("500,000");
      await expect(page.getByTestId("seg-added").first()).toContainText("1,000,000");
      const change = page.locator('[data-testid="rule-change"][data-kind="changed"]');
      await expect(change).toHaveCount(1);
      await expect(change.getByTestId("rule-expression")).toContainText("500000");
      await expect(change.getByTestId("rule-expression")).toContainText("1000000");
      await expect(change.getByTestId("affects")).toContainText("Director");
      await expect(change).toContainText("critical");
      // Nothing is applied yet: the model still has the old threshold and the application still runs version 1.
      await page.goto("/runtime");
      await expect(page.getByTestId("source-banner")).toContainText("Running published version 1 (active)");
      await page.goto("/history");
      await page.getByTestId("review-revision").click();
      await expect(page.getByTestId("change-inspector")).toBeVisible();
    });

    await test.step("a critical change needs its acknowledgement, and the impact is sorted", async () => {
      const change = page.locator('[data-testid="rule-change"][data-kind="changed"]');
      await change.getByTestId("accept-rule").check();
      await expect(change.getByTestId("ack-critical")).toBeVisible();
      await expect(page.getByTestId("new-errors")).toContainText("RULE_NOT_EXECUTABLE");
      await expect(page.getByTestId("review-apply")).toBeDisabled();
      await change.getByTestId("ack-critical").check();
      await expect(page.getByTestId("new-errors")).toHaveCount(0);
      await expect(page.getByTestId("impact-class")).toHaveAttribute("data-class", "compatible");
      await expect(page.getByTestId("model-diff")).toContainText("expression:");
      await expect(page.getByTestId("model-diff")).toContainText("1000000");
      await expect(page.locator('[data-testid="impact-item"][data-code="RULE_CHANGED"]')).toContainText("Requests already running stay on the version they started with");
      await expect(page.getByTestId("review-apply")).toBeEnabled();
    });

    await test.step("a request for 750,000 needs three approvals now and two after the change, run by the real engine", async () => {
      await request(page);
      await expect(approvals(page, "a")).toHaveText("3");
      await expect(approvals(page, "b")).toHaveText("2");
      await expect(page.getByTestId("xv-verdict")).toContainText("3 approvals against 2");
      await expect(page.getByTestId("xv-rule-differences")).toContainText("1000000");
      await expect(page.getByTestId("xv-isolation")).toContainText("Simulated result");
      await axe(page, "inspector");
    });

    await test.step("approving writes the change to the draft only", async () => {
      await page.getByTestId("review-apply").click();
      await expect(page.getByTestId("confirm-panel")).toContainText("Each decision is recorded in the audit history");
      await page.getByTestId("confirm-apply").click();
      await expect(page.getByTestId("apply-result")).toContainText("Revision adopted. 1 change applied to the draft, no record changed.");
      await page.goto("/runtime");
      await expect(page.getByTestId("source-banner")).toContainText("Running published version 1 (active)");
      await page.goto("/history");
      await expect(page.locator('[data-testid="sync-doc"][data-pending="yes"]')).toHaveCount(0);
      await tab(page, "Timeline");
      await expect(page.locator('[data-testid="timeline-entry"][data-kind="revision"]')).toHaveCount(5);
      await expect(page.locator('[data-testid="timeline-entry"]').filter({ hasText: "CANDIDATE_CHANGE_APPROVED" })).toHaveCount(1);
    });

    await test.step("publishing version 2 is a separate step and is classified against version 1", async () => {
      await page.goto("/publish");
      await page.getByTestId("publish-summary").fill("Director approval above 1,000,000");
      await page.getByTestId("publish").click();
      await expect(page.getByTestId("publish-message")).toContainText("Published version 2 (compatible against the version before)");
      await page.getByTestId("version-row").first().getByTestId("activate").click();
      await expect(page.getByTestId("publish-message")).toContainText("Version 2 is now the active version");
      await page.goto("/runtime");
      await expect(page.getByTestId("source-banner")).toContainText("Running published version 2 (active)");
    });

    await test.step("the history compares versions, and a rollback publishes version 1 again without reversing anything", async () => {
      await page.goto("/history");
      await tab(page, "Versions and rollback");
      await expect(page.getByTestId("draft-diff-summary")).toContainText("same as version 2");
      await expect(page.getByTestId("history-row")).toHaveCount(2);
      await page.getByTestId("rollback-1").click();
      await expect(page.getByTestId("rollback-notice")).toContainText("does not reverse anything that was decided or completed");
      await expect(page.getByTestId("rollback-items")).toContainText("Rule changed");
      await axe(page, "versions");
      await page.getByTestId("confirm-rollback").click();
      await expect(page.getByTestId("rollback-result")).toContainText("Version 1 is published again as version 3");
      await expect(page.getByTestId("history-row")).toHaveCount(3);
      await expect(page.getByTestId("rollback-mark")).toContainText("Rollback to version 1");
      await page.goto("/runtime");
      await expect(page.getByTestId("source-banner")).toContainText("Running published version 3 (active)");
      await page.goto("/history");
      await tab(page, "Versions and rollback");
      await expect(page.getByTestId("history-row")).toHaveCount(3);
    });

    await test.step("two published versions are compared in the lab, and the traces are laid side by side", async () => {
      await page.goto("/lab");
      await page.getByTestId("xv-source-a").selectOption({ label: "Version 2" });
      await page.getByTestId("xv-source-b").selectOption({ label: "Version 3 (active)" });
      await request(page);
      await expect(approvals(page, "a")).toHaveText("2");
      await expect(approvals(page, "b")).toHaveText("3");
      await expect(page.locator('[data-testid="xv-trace"] tr[data-differs="yes"]').first()).toBeVisible();
      await page.getByTestId("xv-source-a").selectOption({ label: "Version 1" });
      await request(page);
      await expect(page.getByTestId("xv-verdict")).toContainText("Both configurations treat this request the same way");
      await axe(page, "lab compare");
    });

    await test.step("export: a bundle only with a confirmation, CSV and JSON of records, a printable report", async () => {
      await page.goto("/port");
      await expect(page.getByTestId("export-bundle")).toBeEnabled();
      await page.getByTestId("bundle-entity-Budget").check();
      await expect(page.getByTestId("export-bundle")).toBeDisabled();
      await page.getByTestId("bundle-confirm-sensitive").check();
      await page.getByTestId("bundle-sources").check();
      const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-bundle").click()]);
      const out = path.join(dir, "export.weavebundle.zip");
      await download.saveAs(out);
      await expect(page.getByTestId("bundle-message")).toContainText("Records: 6 Budget. Original documents: 5");
      const read = await importBundle(new Uint8Array(readFileSync(out)));
      expect(read.ok).toBe(true);
      if (read.ok) {
        expect(read.records).toHaveLength(6);
        expect(read.sources).toHaveLength(5);
        expect(read.manifest.includes.sensitiveDataConfirmed).toBe(true);
        expect(JSON.stringify(read.document.businessRules)).toContain("1000000");
      }

      await page.getByTestId("bundle-entity-Budget").uncheck();
      await page.getByTestId("bundle-sources").uncheck();
      const [plain] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-bundle").click()]);
      const plainFile = path.join(dir, "plain.weavebundle.zip");
      await plain.saveAs(plainFile);
      const plainRead = await importBundle(new Uint8Array(readFileSync(plainFile)));
      expect(plainRead.ok && plainRead.records.length === 0 && plainRead.sources.length === 0).toBe(true);

      await page.getByTestId("records-entity").selectOption({ label: "Budget (6)" });
      const [csv] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-csv").click()]);
      const csvFile = path.join(dir, "budget.csv");
      await csv.saveAs(csvFile);
      const lines = readFileSync(csvFile, "utf8").trim().split("\r\n");
      expect(lines[0]).toBe("Cost Center,Department,Remaining");
      expect(lines).toHaveLength(7);
      const [json] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-records-json").click()]);
      const jsonFile = path.join(dir, "budget.json");
      await json.saveAs(jsonFile);
      expect((JSON.parse(readFileSync(jsonFile, "utf8")) as { records: unknown[] }).records).toHaveLength(6);

      await page.getByTestId("show-report").click();
      await expect(page.getByTestId("report")).toContainText("contains no record and no imported document");
      await expect(page.getByTestId("report-title")).toHaveText("Procurement 05");
      await expect(page.getByTestId("print-report")).toBeVisible();
      await axe(page, "port report");
      writeFileSync(path.join(dir, "bundle-path.txt"), out);
    });

    await test.step("malformed bundles are refused with the reason, and nothing is added", async () => {
      await page.goto("/port");
      const good = readFileSync(path.join(dir, "export.weavebundle.zip"));
      await page.getByTestId("import-file").setInputFiles({ name: "cut.zip", mimeType: "application/zip", buffer: good.subarray(0, good.byteLength - 60) });
      await expect(page.getByTestId("issue-list")).toContainText("BUNDLE_MALFORMED");
      const hostile = Buffer.from(await createZip([{ name: "scripts/run.js", bytes: new TextEncoder().encode("alert(1)") }]));
      await page.getByTestId("import-file").setInputFiles({ name: "hostile.zip", mimeType: "application/zip", buffer: hostile });
      await expect(page.getByTestId("issue-list")).toContainText("BUNDLE_UNSAFE_ENTRY");
      await page.getByTestId("import-file").setInputFiles({ name: "notes.zip", mimeType: "application/zip", buffer: Buffer.from("PK not an archive") });
      await expect(page.getByTestId("issue-list")).toContainText("BUNDLE_MALFORMED");
      await expect(page.getByTestId("bundle-preview")).toHaveCount(0);
      await page.goto("/workspace");
      await expect(page.getByTestId("project-row")).toHaveCount(1);
    });

    await test.step("a clean workspace opens the exported bundle, with its records and documents", async () => {
      await page.goto("/data");
      await page.getByTestId("confirm-name").fill("Default workspace");
      await page.getByTestId("delete-workspace").click();
      await expect(page.getByTestId("delete-outcome")).toContainText(/Deleted \d+ records\./);
      await page.goto("/workspace");
      await expect(page.getByText("Create your first project")).toBeVisible();
      await page.goto("/port");
      await page.waitForLoadState("networkidle");
      await page.getByTestId("import-file").setInputFiles(readFileSync(path.join(dir, "bundle-path.txt"), "utf8"));
      await expect(page.getByTestId("bundle-includes")).toContainText("Records: 6", { timeout: 30_000 });
      await page.getByTestId("confirm-bundle-import").click();
      await expect(page.getByTestId("import-success")).toContainText("6 records and 5 original documents restored");
      await page.goto("/history");
      await expect(page.getByTestId("sync-doc")).toHaveCount(4);
      await page.goto("/runtime?source=draft");
      await expect(page.getByTestId("app-name")).toBeVisible();
      await page.getByTestId("app-nav").getByRole("link", { name: "Budget", exact: true }).click();
      await expect(page.getByTestId("record-total")).toHaveText("6 records");
      await page.goto("/guard");
      await expect(page.getByTestId("readiness-status")).toHaveText("Ready to publish");
    });
  });

  test("the history, the readiness center and the port pages are accessible and fit a phone", async ({ page }) => {
    const dir = mkdtempSync(path.join(tmpdir(), "sw-p7b-"));
    const bundleFile = await procurementBundle(dir);
    await page.goto("/port");
    await page.waitForLoadState("networkidle");
    await page.getByTestId("import-file").setInputFiles(bundleFile);
    await page.getByTestId("confirm-bundle-import").click({ timeout: 30_000 });
    await expect(page.getByTestId("import-success")).toBeVisible();
    await page.goto("/history");
    await page.waitForLoadState("networkidle");
    await page.getByTestId("revision-file").setInputFiles(path.join(PHASE07, POLICY));
    await expect(page.getByTestId("revision-match")).toHaveAttribute("data-match", "match", { timeout: 30_000 });
    await page.getByTestId("store-revision").click();
    await expect(page.getByTestId("revision-message")).toContainText("Stored as revision 2");

    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto("/history");
      await expect(page.getByTestId("sync")).toBeVisible();
      await axe(page, `${scheme} history documents`);
      await page.getByTestId("review-revision").click();
      await page.locator('[data-testid="rule-change"][data-kind="changed"]').getByTestId("accept-rule").check();
      await axe(page, `${scheme} inspector`);
      await tab(page, "Compare versions");
      await axe(page, `${scheme} compare`);
      await page.goto("/guard");
      await expect(page.getByTestId("readiness")).toBeVisible();
      await axe(page, `${scheme} guard`);
      await page.goto("/port");
      await expect(page.getByTestId("bundle-export")).toBeVisible();
      await axe(page, `${scheme} port`);
    }

    await page.emulateMedia({ colorScheme: "light" });
    await page.setViewportSize({ width: 390, height: 844 });
    for (const route of ["/history", "/guard", "/port"]) {
      await page.goto(route);
      await expect(page.locator("main h1")).toBeVisible();
      await noHorizontalScroll(page);
    }
    await page.goto("/history");
    await page.getByTestId("review-revision").click();
    await expect(page.getByTestId("change-inspector")).toBeVisible();
    await noHorizontalScroll(page);
    await tab(page, "Versions and rollback");
    await noHorizontalScroll(page);
  });
});
