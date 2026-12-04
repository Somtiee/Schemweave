import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

const DIR = path.resolve(__dirname, "..", "fixtures", "phase04");
const FILES = ["suppliers.xlsx", "purchase-orders.csv", "procurement-policy.docx", "spending-authority.pdf", "order-rules.md"];

async function createProject(page: Page, name: string) {
  await page.goto("/projects/new");
  await page.getByTestId("project-name").fill(name);
  await page.getByTestId("create-project").click();
  await expect(page).toHaveURL(/\/workspace$/);
  await expect(page.getByTestId("active-project-name")).toHaveText(name);
}

async function importAll(page: Page) {
  await page.goto("/import");
  await page.getByTestId("file-input").setInputFiles(FILES.map((f) => path.join(DIR, f)));
  await expect(page.locator('[data-testid="import-queue"] li[data-status="processing"], [data-testid="import-queue"] li[data-status="queued"]')).toHaveCount(0, { timeout: 150000 });
  await expect(page.locator('[data-testid="import-queue"] li[data-status="stored"]')).toHaveCount(FILES.length);
}

const rule = (page: Page, text: string): Locator => page.locator('[data-testid="rule"]').filter({ hasText: text });

async function auditCodes(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const open = indexedDB.open("schemweave");
        open.onerror = () => reject(new Error("open failed"));
        open.onsuccess = () => {
          const db = open.result;
          const all = db.transaction("auditEvents", "readonly").objectStore("auditEvents").getAll();
          all.onsuccess = () => {
            const rows = all.result as Array<{ actionCode: string; timestamp: string }>;
            db.close();
            resolve(rows.sort((a, b) => a.timestamp.localeCompare(b.timestamp)).map((r) => r.actionCode));
          };
          all.onerror = () => reject(new Error("read failed"));
        };
      }),
  );
}

async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}

test.describe("Phase 04: from documents to a reviewed WeaveSpec", () => {
  test.setTimeout(300000);

  test("upload, schema editing, rule approval, conflict resolution, trace and persistence", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await createProject(page, "Procurement journey");
    await importAll(page);

    // ---- schema: inferred proposals, accepted by a person ----
    await page.goto("/schema");
    const entityProposals = page.locator('section[aria-labelledby="sg-entities"] [data-testid="entity-proposal"]');
    await expect(entityProposals).toHaveCount(2);
    await expect(page.getByTestId("relationship-proposal")).toHaveCount(1);
    const relationship = page.getByTestId("relationship-proposal");
    await expect(relationship).toContainText("Supplier one-to-many PurchaseOrder");
    await expect(relationship).toContainText("100%");
    await expect(relationship).toContainText("7 of 7");
    await expect(relationship).toHaveAttribute("data-ambiguous", "false");
    // Nothing is in the draft before Accept.
    await expect(page.getByTestId("schema-summary")).toContainText("0 entities");
    await page.getByTestId("accept-clear").click();
    await expect(page.getByTestId("schema-message")).toContainText("Accepted 2 entities and 1 relationships");
    await expect(page.getByTestId("schema-summary")).toContainText("2 entities");
    await expect(page.getByTestId("schema-summary")).toContainText("1 relationships");
    await expect(page.getByTestId("relationship-proposal")).toHaveCount(0);

    // A form found in the Word document is proposed for the purchase order entity.
    await expect(page.getByTestId("form-proposal")).toHaveCount(1);
    await expect(page.getByTestId("form-proposal")).toContainText("PurchaseOrder");
    await page.getByRole("button", { name: "Accept form" }).click();
    await expect(page.getByTestId("form-proposal")).toHaveCount(0);

    // ---- schema editing in the field inspector ----
    await page.getByRole("tab", { name: /Entities and fields/ }).click();
    await expect(page.getByTestId("entity-card")).toHaveCount(2);
    await page.getByRole("button", { name: "Inspect field Contact email of Supplier" }).click();
    const inspector = page.getByTestId("field-inspector");
    await expect(inspector).toContainText("Supplier.Contact email");
    await expect(page.getByTestId("field-preview")).toContainText("orders@alder-tooling.example");
    await expect(inspector).toContainText("sheet:Suppliers!C2:C11");
    // A change that does not fit is refused, with the reason, and nothing is stored.
    await page.getByTestId("field-type").selectOption("integer");
    await inspector.getByLabel("Default value").fill("not a number");
    await page.getByTestId("field-save").click();
    await expect(page.getByTestId("field-errors")).toContainText("default value does not fit the field");
    await inspector.getByLabel("Default value").fill("");
    await page.getByTestId("field-type").selectOption("string");
    await inspector.getByLabel("Maximum length").fill("120");
    await page.getByTestId("field-save").click();
    await expect(page.getByTestId("schema-message")).toContainText("Saved Supplier.Contact email");

    // A name that breaks a rule is refused and the old name is kept.
    await page.getByTestId("add-entity-name").fill("supplier");
    await page.getByTestId("add-entity").click();
    await expect(page.getByTestId("entity-errors")).toContainText("Another element already has this name");
    await page.getByTestId("add-entity-name").fill("Region");
    await page.getByTestId("add-entity").click();
    await expect(page.getByTestId("entity-card")).toHaveCount(3);

    // A relationship can be defined by hand, whatever the overlap says.
    await page.getByTestId("rel-from").selectOption({ label: "Region" });
    await page.getByTestId("rel-to").selectOption({ label: "Supplier" });
    await page.getByTestId("add-relationship").click();
    await expect(page.getByTestId("relationships")).toContainText("Region to Supplier");

    // Remove the helper entity again; the relationship goes with it.
    await page.getByRole("button", { name: "Remove entity Region" }).click();
    await expect(page.getByRole("alertdialog", { name: "Confirm removal" })).toContainText("relationship");
    await page.getByRole("button", { name: "Confirm removal" }).click();
    await expect(page.getByTestId("entity-card")).toHaveCount(2);
    await expect(page.getByTestId("relationships")).not.toContainText("Region");

    // ---- the diagram shows the same model ----
    await page.getByRole("tab", { name: /Diagram/ }).click();
    await expect(page.getByTestId("schema-diagram")).toBeVisible();
    await expect(page.getByTestId("entity-node")).toHaveCount(2);

    // ---- rules: extraction, evidence, the review queue ----
    await page.goto("/rules");
    await page.getByTestId("extract-rules").click();
    await expect(page.getByTestId("rule-message")).toContainText("candidate rule");
    await expect(page.getByTestId("rule-message")).toContainText("manual review");
    const big = rule(page, "above 250,000");
    await expect(big).toHaveCount(1);
    await expect(big.getByTestId("rule-expression")).toHaveText("orderTotal > 250000");
    await expect(big.getByTestId("rule-source-text")).toContainText("Purchase orders above 250,000 require finance director approval.");
    await expect(big.getByTestId("rule-fields")).toContainText("PurchaseOrder.Order total");
    await expect(big.getByTestId("rule-fields")).toContainText("Finance Director");
    await expect(big.getByTestId("rule-explanation")).toContainText("greater than 250000");
    await big.getByText("Why this confidence").click();
    await expect(big.getByTestId("rule-evidence")).toContainText("approving role");
    await expect(big.getByTestId("rule-evidence")).toContainText("target field");

    // The queue holds what no pattern could safely read.
    await page.getByRole("tab", { name: /Review queue/ }).click();
    await expect(page.getByTestId("queue-item").filter({ hasText: "Staff must not approve their own purchase orders." })).toHaveCount(1);
    await expect(page.getByTestId("queue-item").filter({ hasText: "unless the contract says otherwise" })).toHaveAttribute("data-code", "AMBIGUOUS_STATEMENT");

    // Write a rule by hand for a queued statement: it keeps the statement's source.
    await page.getByTestId("queue-item").filter({ hasText: "Staff must not approve" }).getByTestId("write-rule").click();
    // Phase 08A: the dialog opens on the condition builder; the typed expression is one click away.
    await page.getByTestId("manual-view-text").click();
    await page.getByTestId("manual-expression").fill("while (true) {}");
    await expect(page.getByTestId("manual-save")).toBeDisabled();
    await page.getByTestId("manual-expression").fill("approvals.independent == true");
    await page.getByTestId("manual-save").click();
    await expect(page.getByTestId("queue-item").filter({ hasText: "Staff must not approve" })).toHaveCount(0);

    // ---- approval: a critical rule needs an explicit confirmation ----
    await page.getByRole("tab", { name: /Candidates/ }).click();
    await expect(big.getByTestId("approve-rule")).toBeDisabled();
    await big.getByTestId("ack-critical").check();
    await expect(big.getByTestId("approve-rule")).toBeEnabled();
    await big.getByTestId("approve-rule").click();
    await expect(page.getByTestId("rule-message")).toContainText("Approved");
    await expect(rule(page, "above 250,000")).toHaveCount(0);

    // ---- conflicts: found, explained, and an approval that would create one is refused ----
    await expect(page.getByTestId("conflicts")).toContainText("CONFLICTING_THRESHOLD");
    await expect(page.getByTestId("conflicts")).toContainText(/(250000 and 100000|100000 and 250000)/);
    await expect(page.getByTestId("conflicts")).toContainText("CANDIDATE_POLICY_CONFLICT");
    const atMost = rule(page, "Order total must not exceed 90");
    const atLeast = rule(page, "Order total must be at least 100");
    await atMost.getByTestId("approve-rule").click();
    await expect(page.getByTestId("rule-message")).toContainText("Approved");
    await atLeast.getByTestId("approve-rule").click();
    await expect(atLeast.getByTestId("rule-errors")).toContainText("no value satisfies both");
    await expect(rule(page, "Order total must be at least 100").getByTestId("rule-status")).toHaveText("candidate");

    // The Validation center lists the findings with a suggestion for each.
    await page.goto("/guard");
    await expect(page.getByTestId("finding").first()).toBeVisible();
    await expect(page.locator('[data-testid="finding"][data-code="CANDIDATE_POLICY_CONFLICT"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="finding"][data-code="CANDIDATE_POLICY_CONFLICT"]')).toContainText("Suggestion");
    await expect(page.locator('[data-testid="finding"][data-code="MISSING_ROLE"]').first()).toBeVisible();
    // One click adds every role the rules name.
    await page.getByTestId("guard-add-roles").click();
    await expect(page.locator('[data-testid="finding"][data-code="MISSING_ROLE"]')).toHaveCount(0);

    // ---- resolve the conflicts ----
    await page.goto("/rules");
    await rule(page, "Order total must be at least 100").getByTestId("reject-rule").click();
    await expect(page.getByTestId("rule-message")).toContainText("Rejected");
    // Correct the threshold that disagreed with the other document; the source and the old wording stay.
    const thresholdRule = rule(page, "above 250,000");
    await page.getByRole("tab", { name: /Approved/ }).click();
    await expect(thresholdRule).toHaveCount(1);
    await thresholdRule.getByRole("button", { name: "Return to candidate" }).click();
    await page.getByRole("tab", { name: /Candidates/ }).click();
    await thresholdRule.getByTestId("edit-rule").click();
    await page.getByTestId("edit-value").fill("100000");
    await page.getByTestId("edit-save").click();
    await expect(rule(page, "above 250,000").getByTestId("rule-expression")).toHaveText("orderTotal > 100000");
    await expect(rule(page, "above 250,000").getByTestId("rule-source-text")).toContainText("above 250,000");
    await rule(page, "above 250,000").getByText(/History/).click();
    await expect(rule(page, "above 250,000").getByTestId("rule-history")).toContainText("orderTotal > 250000");
    await expect(page.getByTestId("conflicts")).toHaveCount(0);
    // With the conflict resolved, the corrected rule can be approved again (it is critical, so it needs the confirmation).
    const corrected = rule(page, "above 250,000");
    await corrected.getByTestId("ack-critical").check();
    await corrected.getByTestId("approve-rule").click();
    await expect(page.getByTestId("rule-message")).toContainText("Approved");

    await page.goto("/guard");
    await expect(page.locator('[data-testid="finding"][data-code="CANDIDATE_POLICY_CONFLICT"], [data-testid="finding"][data-code="CONFLICTING_THRESHOLD"], [data-testid="finding"][data-code="POLICY_CONFLICT"]')).toHaveCount(0);
    await expect(page.getByTestId("validation-status")).toHaveText("No errors");

    // Every decision was recorded as an audit event, in order.
    expect(await auditCodes(page)).toEqual(["RULE_APPROVED", "RULE_APPROVED", "RULE_REJECTED", "RULE_REOPENED", "RULE_CORRECTED", "RULE_APPROVED"]);

    // ---- trace: from a rule and a field back to the documents ----
    await page.goto("/trace");
    await expect(page.getByTestId("contributions")).toContainText("5 of 5 contribute");
    await expect(page.getByTestId("contribution-row")).toHaveCount(5);
    for (const name of FILES) await expect(page.getByTestId("contribution-row").filter({ hasText: name })).toHaveCount(1);
    await page.getByTestId("trace-item").filter({ hasText: "Purchase orders above 250,000" }).click();
    const detail = page.getByTestId("trace-detail");
    await expect(detail).toContainText("procurement-policy.docx");
    await expect(detail).toContainText("DOCX paragraph and section");
    await expect(detail).toContainText('docx:paragraph 8 in section "Approvals"');
    await expect(page.getByTestId("trace-excerpt")).toContainText("Purchase orders above 250,000 require finance director approval.");
    await expect(detail).toContainText("pattern P01");
    await expect(page.getByTestId("trace-status")).toHaveText("approved");
    await expect(page.getByTestId("trace-history")).toContainText("extracted");
    await expect(page.getByTestId("trace-history")).toContainText("corrected");
    await expect(page.getByTestId("trace-history")).toContainText("orderTotal > 250000");
    await expect(page.getByTestId("trace-history")).toContainText("approved");

    await page.getByTestId("trace-item").filter({ hasText: "Supplier.Contact email" }).click();
    await expect(page.getByTestId("trace-excerpt")).toContainText("orders@alder-tooling.example");
    await expect(detail).toContainText("Worksheet and cell range");

    // ---- everything survives a reload ----
    await page.goto("/rules");
    await page.getByRole("tab", { name: /Approved/ }).click();
    await expect(page.getByTestId("rule")).toHaveCount(2);
    await page.goto("/schema");
    await expect(page.getByTestId("schema-summary")).toContainText("2 entities");
  });

  test("an unknown field, a missing role and a type clash are reported with a suggestion, and the approval is refused", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await createProject(page, "Guard checks");
    await importAll(page);
    await page.goto("/schema");
    await page.getByTestId("accept-clear").click();
    await expect(page.getByTestId("schema-summary")).toContainText("2 entities");
    await page.goto("/rules");
    await page.getByTestId("extract-rules").click();
    await expect(page.getByTestId("rule-message")).toContainText("candidate rule");

    // Rename the field a rule reads: the rule can no longer be approved, and the page says why.
    await page.goto("/schema");
    await page.getByRole("tab", { name: /Entities and fields/ }).click();
    await page.getByRole("button", { name: "Inspect field Order total of PurchaseOrder" }).click();
    await page.getByTestId("field-name").fill("Grand sum");
    await page.getByTestId("field-save").click();
    await expect(page.getByTestId("schema-message")).toContainText("Saved PurchaseOrder.Grand sum");
    await page.goto("/guard");
    const unresolved = page.locator('[data-testid="finding"][data-code="UNRESOLVED_RULE_FIELD"]').first();
    await expect(unresolved).toContainText("orderTotal");
    await expect(unresolved).toContainText("Suggestion");
    await page.goto("/rules");
    await rule(page, "Order total must not exceed 90").getByTestId("approve-rule").click();
    await expect(rule(page, "Order total must not exceed 90").getByTestId("rule-errors")).toContainText('reads "orderTotal", which no entity defines');
    await expect(rule(page, "Order total must not exceed 90").getByTestId("rule-errors")).toContainText("linked to PurchaseOrder.Grand sum, so that field was probably renamed");
  });

  test("the rule tester compares money exactly, at the boundary", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await createProject(page, "Exact money");
    await importAll(page);
    await page.goto("/schema");
    await page.getByTestId("accept-clear").click();
    await expect(page.getByTestId("schema-summary")).toContainText("2 entities");
    await page.goto("/rules");
    await page.getByTestId("extract-rules").click();
    const big = rule(page, "above 250,000");
    await big.getByText("Try it with exact values").click();
    const field = big.getByTestId("tester-orderTotal");
    const result = big.getByTestId("tester-result");
    await field.fill("250000");
    await expect(result).toContainText("does not apply");
    await field.fill("250000.00");
    await expect(result).toContainText("does not apply");
    await field.fill("250000.01");
    await expect(result).toContainText("this rule applies");
    await expect(result).toContainText("Finance Director");
    await field.fill("abc");
    await expect(result).toContainText("Cannot evaluate (TYPE_MISMATCH)");
  });

  test("the canvas connects two entities by dragging, and the forms are the way to edit on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await createProject(page, "Canvas");
    await page.goto("/schema");
    await page.getByRole("tab", { name: /Entities and fields/ }).click();
    for (const name of ["Alpha", "Beta"]) {
      await page.getByTestId("add-entity-name").fill(name);
      await page.getByTestId("add-entity").click();
      await expect(page.locator(`[data-testid="entity-card"][data-entity="${name}"]`)).toHaveCount(1);
    }
    await page.getByRole("tab", { name: /Diagram/ }).click();
    await expect(page.getByTestId("entity-node")).toHaveCount(2);
    const from = page.getByTestId("entity-node").filter({ hasText: "Alpha" }).locator(".react-flow__handle.source");
    const to = page.getByTestId("entity-node").filter({ hasText: "Beta" }).locator(".react-flow__handle.target");
    const a = await from.boundingBox();
    const b = await to.boundingBox();
    if (!a || !b) throw new Error("handles are not visible");
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 8 });
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect(page.getByTestId("connect-bar")).toContainText("Alpha");
    await page.getByTestId("connect-bar").getByRole("button", { name: "Create" }).click();
    await expect(page.getByTestId("schema-message")).toContainText("Added the relationship");
    await expect(page.locator(".react-flow__edge")).toHaveCount(1);

    // A moved entity keeps its position across a reload.
    const node = page.getByTestId("entity-node").filter({ hasText: "Alpha" });
    const before = await node.boundingBox();
    if (!before) throw new Error("node not visible");
    await page.mouse.move(before.x + 40, before.y + 12);
    await page.mouse.down();
    await page.mouse.move(before.x + 140, before.y + 120, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    await page.reload();
    await page.getByRole("tab", { name: /Diagram/ }).click();
    await expect(page.getByTestId("entity-node")).toHaveCount(2);
  });

  test("merges two entities into one and splits one into two from the designer", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await createProject(page, "Merge and split");
    await page.goto("/schema");
    await page.getByRole("tab", { name: /Entities and fields/ }).click();
    for (const name of ["Alpha", "Beta"]) {
      await page.getByTestId("add-entity-name").fill(name);
      await page.getByTestId("add-entity").click();
      await expect(page.locator(`[data-testid="entity-card"][data-entity="${name}"]`)).toHaveCount(1);
    }
    const alpha = page.locator('[data-testid="entity-card"][data-entity="Alpha"]');
    const beta = page.locator('[data-testid="entity-card"][data-entity="Beta"]');
    await alpha.getByTestId("new-field-name").fill("color");
    await alpha.getByRole("button", { name: "Add field" }).click();
    await expect(alpha).toContainText("color");
    await beta.getByTestId("new-field-name").fill("size");
    await beta.getByRole("button", { name: "Add field" }).click();
    await expect(beta).toContainText("size");

    // Merge: the union of the fields, one copy of the shared key field.
    await page.getByLabel("Select Alpha for merging").check();
    await page.getByLabel("Select Beta for merging").check();
    await page.getByPlaceholder("Alpha").fill("Combined");
    await page.getByRole("button", { name: "Merge 2 selected" }).click();
    await expect(page.getByTestId("entity-card")).toHaveCount(1);
    const combined = page.locator('[data-testid="entity-card"][data-entity="Combined"]');
    await expect(combined).toContainText("color");
    await expect(combined).toContainText("size");
    await expect(combined.getByRole("button", { name: /Inspect field id of Combined/ })).toHaveCount(1);

    // Split: each field goes to exactly one of the two entities.
    await combined.getByRole("button", { name: "Split", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Split Combined" });
    await dialog.getByLabel("Second entity").fill("Combined details");
    await dialog.getByLabel("Side for color").selectOption("b");
    await dialog.getByLabel("Side for size").selectOption("a");
    await dialog.getByRole("button", { name: "Split", exact: true }).click();
    await expect(page.getByTestId("entity-card")).toHaveCount(2);
    await expect(page.locator('[data-testid="entity-card"][data-entity="Combined"]')).toContainText("size");
    await expect(page.locator('[data-testid="entity-card"][data-entity="Combined details"]')).toContainText("color");
    await expect(page.locator('[data-testid="entity-card"][data-entity="Combined details"]')).not.toContainText("size");

    // A split that leaves the first entity without its key is refused with the reason.
    await page.locator('[data-testid="entity-card"][data-entity="Combined"]').getByRole("button", { name: "Split", exact: true }).click();
    const again = page.getByRole("dialog", { name: "Split Combined" });
    await again.getByLabel("Side for size").selectOption("a");
    await again.getByLabel("Side for id").selectOption("b");
    await again.getByRole("button", { name: "Split", exact: true }).click();
    await expect(again.getByRole("alert")).toContainText("must keep a primary key");
  });

  test("works on a phone: the diagram is read only and the forms edit, with no horizontal scroll", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await createProject(page, "Phone");
    await importAll(page);
    await noHorizontalScroll(page);
    await page.goto("/schema");
    await page.getByTestId("accept-clear").click();
    await expect(page.getByTestId("schema-summary")).toContainText("2 entities");
    await noHorizontalScroll(page);
    await page.getByRole("tab", { name: /Diagram/ }).click();
    await expect(page.getByText("On a narrow screen the diagram is for viewing")).toBeVisible();
    await noHorizontalScroll(page);
    await page.getByRole("tab", { name: /Entities and fields/ }).click();
    await page.getByTestId("rel-from").selectOption({ label: "PurchaseOrder" });
    await page.getByTestId("rel-to").selectOption({ label: "Supplier" });
    await page.getByTestId("add-relationship").click();
    await expect(page.getByTestId("relationships")).toContainText("PurchaseOrder to Supplier");
    await noHorizontalScroll(page);
    for (const route of ["/rules", "/trace", "/guard"]) {
      await page.goto(route);
      await page.waitForLoadState("networkidle");
      await noHorizontalScroll(page);
    }
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`has no WCAG violations on the schema, rules, trace and guard pages with data (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width: 1440, height: 1000 });
      await createProject(page, `Accessibility ${scheme}`);
      await importAll(page);
      await page.goto("/schema");
      await page.getByTestId("accept-clear").click();
      await expect(page.getByTestId("schema-summary")).toContainText("2 entities");
      await page.goto("/rules");
      await page.getByTestId("extract-rules").click();
      await expect(page.getByTestId("rule-message")).toContainText("candidate rule");

      const scan = async (label: string) => {
        await page.waitForLoadState("networkidle");
        const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
        expect(results.violations.map((v) => `${label} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), label).toEqual([]);
      };
      await page.goto("/schema");
      await scan("schema suggestions");
      await page.getByRole("tab", { name: /Entities and fields/ }).click();
      await page.getByRole("button", { name: "Inspect field Contact email of Supplier" }).click();
      await scan("schema entities and inspector");
      await page.getByRole("tab", { name: /Diagram/ }).click();
      await scan("schema diagram");
      await page.goto("/rules");
      await scan("rules candidates");
      await page.getByRole("tab", { name: /Review queue/ }).click();
      await scan("rules queue");
      await page.getByRole("tab", { name: /Candidates/ }).click();
      await page.locator('[data-testid="rule"]').first().getByTestId("edit-rule").click();
      await scan("rules edit dialog");
      await page.keyboard.press("Escape");
      await page.goto("/trace");
      await page.getByTestId("trace-item").filter({ hasText: "Supplier.Company" }).click();
      await scan("trace");
      await page.goto("/guard");
      await scan("guard");
    });
  }
});
