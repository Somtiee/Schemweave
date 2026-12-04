import path from "node:path";
import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";

const DIR = path.resolve(__dirname, "..", "fixtures", "phase05");
const FILES = ["procurement-approval-policy.md", "approval-procedure.txt", "budgets.csv", "purchase-requests.csv"];

async function createProject(page: Page, name: string) {
  await page.goto("/projects/new");
  await page.getByTestId("project-name").fill(name);
  await page.getByTestId("create-project").click();
  await expect(page).toHaveURL(/\/workspace$/);
  await expect(page.getByTestId("active-project-name")).toHaveText(name);
}

const rule = (page: Page, text: string): Locator => page.locator('[data-testid="rule"]').filter({ hasText: text });

async function approve(page: Page, text: string, critical: boolean) {
  const r = rule(page, text);
  await expect(r).toHaveCount(1);
  if (critical) await r.getByTestId("ack-critical").check();
  await r.getByTestId("approve-rule").click();
  await expect(page.getByTestId("rule-message")).toContainText("Approved");
  await expect(rule(page, text)).toHaveCount(0);
}

async function counts(page: Page): Promise<Record<string, number>> {
  return page.evaluate(
    () =>
      new Promise<Record<string, number>>((resolve, reject) => {
        const open = indexedDB.open("schemweave");
        open.onerror = () => reject(new Error("open failed"));
        open.onsuccess = () => {
          const db = open.result;
          const names = ["operationalRecords", "workflowInstances", "workflowEvents", "publishedVersions", "simulationRecords", "auditEvents"];
          const tx = db.transaction(names, "readonly");
          const out: Record<string, number> = {};
          let left = names.length;
          for (const n of names) {
            const c = tx.objectStore(n).count();
            c.onsuccess = () => {
              out[n] = c.result;
              if (--left === 0) {
                db.close();
                resolve(out);
              }
            };
          }
        };
      }),
  );
}

async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}

const instance = (page: Page, amount: string) => page.locator('[data-testid="instance"]').filter({ has: page.getByTestId("instance-amount").getByText(`Amount ${amount}`, { exact: true }) });

async function actAs(page: Page, role: string) {
  await page.getByTestId("acting-role").selectOption(role);
}

async function submitRequest(page: Page, amount: string, center: string) {
  await actAs(page, "Requester");
  await page.getByTestId("start-Description").fill(`Synthetic purchase ${amount}`);
  await page.getByTestId("start-Cost Center").selectOption(center);
  await page.getByTestId("start-Amount").fill(amount);
  await page.getByTestId("start-instance").click();
}

async function approveAs(page: Page, amount: string, role: string, expected: RegExp) {
  await actAs(page, role);
  const toggle = instance(page, amount).locator("button").first();
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await page.getByTestId("instance-detail").getByTestId("event-approve").click();
  await expect(page.getByTestId("runner-message")).toContainText(expected);
}

test.describe("Phase 05: WeaveFlow and WeaveLab", () => {
  test.setTimeout(420_000);

  test("from procurement documents to an executing approval workflow, and a simulation that changes nothing", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await createProject(page, "Procurement 05");

    await test.step("import the synthetic documents and accept the schema", async () => {
      await page.goto("/import");
      await page.getByTestId("file-input").setInputFiles(FILES.map((f) => path.join(DIR, f)));
      await expect(page.locator('[data-testid="import-queue"] li[data-status="processing"], [data-testid="import-queue"] li[data-status="queued"]')).toHaveCount(0, { timeout: 120_000 });
      await expect(page.locator('[data-testid="import-queue"] li[data-status="stored"]')).toHaveCount(FILES.length);
      await page.goto("/schema");
      await page.getByTestId("accept-clear").click();
      await expect(page.getByTestId("schema-message")).toContainText("Accepted 2 entities and 1 relationships");
    });

    await test.step("approve the approval and limit rules, and write the budget rule from the review queue", async () => {
      await page.goto("/rules");
      await page.getByTestId("extract-rules").click();
      await expect(page.getByTestId("rule-message")).toContainText("candidate rule");
      await approve(page, "All purchase requests require supervisor approval", true);
      await approve(page, "at least 50,000 require finance approval", true);
      await approve(page, "above 500,000 require director approval", true);
      await approve(page, "The amount must be greater than 0", false);
      await page.getByRole("tab", { name: /Review queue/ }).click();
      await page.getByTestId("queue-item").filter({ hasText: "remaining budget of its cost center" }).getByTestId("write-rule").click();
      // Phase 08A: the dialog opens on the condition builder; the typed expression is one click away.
      await page.getByTestId("manual-view-text").click();
      await page.getByTestId("manual-expression").fill("amount <= budget.remaining");
      await page.getByTestId("manual-save").click();
      await page.getByRole("tab", { name: /Candidates/ }).click();
      await approve(page, "remaining budget of its cost center", false);
    });

    await test.step("generate the workflow from the approved rules; every node says where it came from", async () => {
      await page.goto("/workflow");
      await page.getByTestId("generate-workflow").click();
      await page.getByTestId("generate-entity").selectOption({ label: "PurchaseRequest" });
      await expect(page.getByTestId("proposal-notes")).toContainText("Finance approves when amount >= 50000");
      await page.getByTestId("add-proposal").click();
      await expect(page.getByTestId("flow-message")).toContainText("Added the workflow Purchase Request approval");
      await expect(page.getByTestId("flow-node")).toHaveCount(16);
      await expect(page.locator(".react-flow__minimap")).toBeVisible();
      // Nodes can be selected on the canvas or, from the keyboard, with the inspector's selector.
      await page.getByTestId("inspect-select").selectOption({ label: "Finance approval" });
      await expect(page.getByTestId("node-provenance")).toHaveAttribute("data-origin", "rule");
      await expect(page.getByTestId("node-provenance")).toContainText("amount >= 50000");
      await page.getByTestId("inspect-select").selectOption({ label: "Return for correction" });
      await expect(page.getByTestId("node-provenance")).toHaveAttribute("data-origin", "structure");
      await page.getByRole("tab", { name: /Validation/ }).click();
      await expect(page.getByTestId("flow-status")).toHaveText("Executable");
      await expect(page.getByTestId("flow-clean")).toBeVisible();
    });

    await test.step("publish, add budgets, and route requests below, at and above every threshold", async () => {
      await page.getByRole("tab", { name: /Publish and run/ }).click();
      await page.getByTestId("publish-summary").fill("First release of the procurement workflow");
      await page.getByTestId("publish").click();
      await expect(page.getByTestId("publish-message")).toHaveText("Published version 1.");
      await expect(page.getByTestId("role-notice")).toContainText("not secure multi-user authorization");
      for (const [cc, rem] of [
        ["CC-100", "800000.00"],
        ["CC-400", "45000.00"],
      ]) {
        await page.getByTestId("reference-Cost Center").fill(cc as string);
        await page.getByTestId("reference-Department").fill("Synthetic");
        await page.getByTestId("reference-Remaining").fill(rem as string);
        await page.getByTestId("add-reference").click();
        await expect(page.getByTestId("runner-message")).toContainText("Added a Budget record");
      }
      await expect(page.getByTestId("reference-row")).toHaveCount(2);

      await submitRequest(page, "49999.99", "CC-100");
      await expect(page.getByTestId("runner-message")).toContainText("Supervisor approval");
      await approveAs(page, "49999.99", "Supervisor", /Approved \(completed\)/);

      await submitRequest(page, "50000", "CC-100");
      await expect(page.getByTestId("runner-message")).toContainText("Supervisor approval");
      // Finance cannot act before the supervisor: the action is not offered, and the page says whose turn it is.
      await actAs(page, "Finance");
      await expect(page.getByTestId("not-your-turn")).toContainText("waits for Supervisor");
      await approveAs(page, "50000", "Supervisor", /Finance approval/);
      await approveAs(page, "50000", "Finance", /Approved \(completed\)/);

      await submitRequest(page, "500000.01", "CC-100");
      await approveAs(page, "500000.01", "Supervisor", /Finance approval/);
      await approveAs(page, "500000.01", "Finance", /Director approval/);
      await approveAs(page, "500000.01", "Director", /Approved \(completed\)/);

      // Rejection is final.
      await submitRequest(page, "70000", "CC-100");
      await actAs(page, "Supervisor");
      await page.getByTestId("instance-detail").getByTestId("event-reject").click();
      await expect(page.getByTestId("runner-message")).toContainText("Rejected (rejected)");
      await expect(page.getByTestId("instance-detail")).toContainText("finished and accepts no event");

      // Insufficient budget: CC-400 has 45,000.00 left.
      await submitRequest(page, "45000.01", "CC-400");
      await expect(page.getByTestId("runner-message")).toContainText("Rejected: Budget");
      // Invalid input never creates an instance.
      const before = await counts(page);
      await submitRequest(page, "twelve", "CC-100");
      await expect(page.getByTestId("runner-errors")).toContainText("INVALID_INPUT");
      expect(await counts(page)).toEqual(before);

      // The approved amounts were reserved from CC-100 exactly: 800000.00 - 49999.99 - 50000 - 500000.01 = 200000.
      await expect(page.getByTestId("reference-row").filter({ hasText: "CC-100" })).toContainText("200000");
      await actAs(page, "Requester");
      await expect(page.getByTestId("notification").filter({ hasText: "was approved" })).toHaveCount(3);
      await expect(page.getByTestId("notification").filter({ hasText: "was rejected" })).toHaveCount(2);
    });

    await test.step("instances, history and records survive a reload", async () => {
      await page.reload();
      await page.getByRole("tab", { name: /Publish and run/ }).click();
      await expect(page.locator('[data-testid="instance"][data-status="completed"]')).toHaveCount(3);
      await expect(page.locator('[data-testid="instance"][data-status="rejected"]')).toHaveCount(2);
      await instance(page, "500000.01").locator("button").first().click();
      await expect(page.getByTestId("history-row")).toHaveCount(11);
      await expect(page.getByTestId("history")).toContainText("amount > 500000 = true");
    });

    await test.step("WeaveLab: simulate without touching operational data", async () => {
      const before = await counts(page);
      await page.goto("/lab");
      await expect(page.getByTestId("simulated-banner")).toContainText("No operational record, notification or budget was changed");
      await page.getByTestId("scenario-name").fill("Too big for the budget");
      await page.getByTestId("sim-copy-references").click();
      await expect(page.getByTestId("lab-message")).toContainText("Copied 2 Budget records");
      await page.getByTestId("sim-Description").fill("Simulated purchase");
      await page.getByTestId("sim-Cost Center").selectOption("CC-100");
      await page.getByTestId("sim-Amount").fill("600000");
      await page.getByTestId("sim-run").click();
      await expect(page.getByTestId("sim-status")).toHaveText("rejected");
      await expect(page.getByTestId("sim-final")).toHaveText("Rejected: Budget");
      await page.getByTestId("sim-save-scenario").click();
      await expect(page.getByTestId("lab-message")).toContainText("Saved the scenario Too big for the budget");

      // A second scenario within the budget, stepped through and approved interactively.
      await page.getByTestId("scenario-name").fill("Within the budget");
      await page.getByTestId("sim-Amount").fill("150000");
      await page.getByTestId("sim-run").click();
      await expect(page.getByTestId("sim-final")).toHaveText("Supervisor approval");
      await page.getByTestId("sim-next-approve").click();
      await expect(page.getByTestId("sim-final")).toHaveText("Finance approval");
      // A simulated approval by the wrong role is refused and shown as refused.
      await page.getByLabel("Simulated role for the next event").selectOption("Director");
      await page.getByTestId("sim-next-approve").click();
      await expect(page.locator('[data-testid="sim-step"][data-accepted="no"]')).toContainText("ROLE_NOT_PERMITTED");
      await page.getByLabel("Simulated role for the next event").selectOption("");
      await page.getByTestId("sim-next-approve").click();
      await expect(page.getByTestId("sim-final")).toHaveText("Approved");
      await expect(page.getByTestId("sim-status")).toHaveText("completed");
      await expect(page.locator('[data-testid="flow-node"][data-highlight="current"]')).toContainText("Approved");
      await expect(page.getByTestId("sim-steps")).toContainText("amount >= 50000 = true");
      await expect(page.getByTestId("sim-records").last()).toContainText("Remaining: 50000");
      // Step through from the start.
      await page.getByRole("button", { name: "Back to the start" }).click();
      await page.getByTestId("sim-step").click();
      await expect(page.getByText("Showing 1 of 4 steps")).toBeVisible();
      await page.getByTestId("sim-save-scenario").click();
      await expect(page.getByTestId("lab-message")).toContainText("Saved the scenario Within the budget");
      await expect(page.getByTestId("saved-scenario")).toHaveCount(2);

      // Compare the two saved scenarios, rerun one, export the results.
      await page.getByLabel("Compare Too big for the budget").check();
      await page.getByLabel("Compare Within the budget").check();
      await expect(page.getByTestId("comparison")).toContainText("The scenarios end differently");
      await page.getByTestId("saved-scenario").filter({ hasText: "Too big for the budget" }).getByTestId("rerun-scenario").click();
      await expect(page.getByTestId("sim-final")).toHaveText("Rejected: Budget");
      const download = page.waitForEvent("download");
      await page.getByTestId("sim-export").click();
      const file = await download;
      const saved = await file.path();
      const json = JSON.parse(readFileSync(saved as string, "utf8")) as { simulated: boolean; runs: Array<{ simulated: boolean }> };
      expect(json.simulated).toBe(true);
      expect(json.runs[0]?.simulated).toBe(true);
      await page.getByTestId("sim-save-results").click();
      await expect(page.getByTestId("lab-message")).toContainText("simulated records");

      // Nothing operational changed: no record, instance, event or version; only the scenarios (audit) and simulation rows.
      const after = await counts(page);
      expect(after.operationalRecords).toBe(before.operationalRecords);
      expect(after.workflowInstances).toBe(before.workflowInstances);
      expect(after.workflowEvents).toBe(before.workflowEvents);
      expect(after.publishedVersions).toBe(before.publishedVersions);
      expect(after.auditEvents).toBe((before.auditEvents ?? 0) + 2);
      expect(after.simulationRecords).toBeGreaterThan(0);
      await page.goto("/workflow");
      await page.getByRole("tab", { name: /Publish and run/ }).click();
      await expect(page.getByTestId("reference-row").filter({ hasText: "CC-100" })).toContainText("200000");
    });

    await test.step("the designer, the run view and the laboratory pass an accessibility scan", async () => {
      for (const route of ["/workflow", "/lab"]) {
        await page.goto(route);
        await expect(page.getByTestId(route === "/lab" ? "lab" : "flow-designer")).toBeVisible();
        const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
      }
    });
  });

  test("designs a workflow by hand: palette, drag and drop, connect, edit, validate, undo, redo, layout, delete and persist", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await createProject(page, "Designer 05");
    await page.goto("/workflow");
    await expect(page.getByText("This project has no workflows")).toBeVisible();
    await page.getByTestId("new-workflow-name").fill("Leave request");
    await page.getByTestId("create-workflow").click();
    await expect(page.getByTestId("workflow-name")).toHaveText("Leave request");
    await expect(page.getByTestId("flow-node")).toHaveCount(2);

    // Drag a node from the palette onto the canvas.
    const box = await page.getByTestId("flow-canvas").boundingBox();
    if (!box) throw new Error("canvas not visible");
    const transfer = await page.evaluateHandle(() => new DataTransfer());
    await page.locator('[data-testid="palette-item"][data-kind="wait"]').dispatchEvent("dragstart", { dataTransfer: transfer });
    await page.getByTestId("flow-canvas").dispatchEvent("dragover", { dataTransfer: transfer, clientX: box.x + 700, clientY: box.y + 380 });
    await page.getByTestId("flow-canvas").dispatchEvent("drop", { dataTransfer: transfer, clientX: box.x + 700, clientY: box.y + 380 });
    await expect(page.getByTestId("flow-node")).toHaveCount(3);
    // Add one with the keyboard path, as an approval without a role: the error shows on the node.
    await page.getByTestId("add-node-kind").selectOption("approval");
    await page.getByTestId("add-node").click();
    await expect(page.getByTestId("flow-node")).toHaveCount(4);
    const approval = page.locator('[data-testid="flow-node"][data-kind="approval"]');
    await expect(approval.getByTestId("node-issues")).toContainText("error");
    await expect(page.getByTestId("node-inspector").getByTestId("element-issue").first()).toHaveAttribute("data-code", /INVALID_NODE_CONFIGURATION|UNREACHABLE_STATE|DEAD_END_STATE|UNHANDLED_OUTCOME/);
    await expect(page.getByTestId("workflow-errors")).not.toHaveText("0 errors");

    // Undo removes the node, redo brings it back.
    await page.getByTestId("undo").click();
    await expect(page.getByTestId("flow-node")).toHaveCount(3);
    await page.getByTestId("redo").click();
    await expect(page.getByTestId("flow-node")).toHaveCount(4);
    // A workflow with errors cannot be published.
    await page.getByRole("tab", { name: /Publish and run/ }).click();
    await page.getByTestId("publish-summary").fill("Not ready");
    await page.getByTestId("publish").click();
    await expect(page.getByTestId("publish-message")).toContainText("Publication is blocked");
    await expect(page.getByTestId("issue-list")).toContainText("INVALID_NODE_CONFIGURATION");
    await page.getByRole("tab", { name: /Designer/ }).click();
    // Change it into a wait node and rename it: the configuration error disappears.
    await page.locator('[data-testid="flow-node"][data-kind="approval"]').click();
    await expect(page.getByTestId("node-inspector")).toContainText("Approval");
    await page.getByTestId("node-kind").selectOption("wait");
    await page.getByTestId("node-label").fill("Wait for documents");
    await page.getByTestId("save-node").click();
    await expect(page.getByTestId("flow-message")).toContainText("Saved Wait for documents");

    // Connect Start to the dragged node by dragging between handles.
    const start = page.locator('[data-testid="flow-node"][data-kind="start"]');
    // Saving the node scrolled the page to the inspector; bring the canvas back on screen before dragging.
    await page.getByTestId("flow-canvas").scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    const target = page.locator('[data-testid="flow-node"][data-kind="wait"]').filter({ hasText: "Wait for documents" });
    const a = await start.locator(".react-flow__handle.source").boundingBox();
    const b = await target.locator(".react-flow__handle.target").boundingBox();
    if (!a || !b) throw new Error("handles not visible");
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 8 });
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect(page.getByTestId("flow-message")).toContainText("Connected the nodes");
    // The keyboard path for a connection: the form.
    await page.getByTestId("connect-from").selectOption({ label: "Wait for documents" });
    await page.getByTestId("connect-to").selectOption({ label: "End" });
    await page.getByTestId("connect-event").fill("documents-received");
    await page.getByTestId("connect-add").click();
    await expect(page.getByTestId("flow-message")).toContainText("Added the transition");
    await expect(page.locator(".react-flow__edge")).toHaveCount(3);

    // Edit a transition: an invalid condition is refused with the parser's reason.
    await page.getByTestId("inspect-select").selectOption({ label: "Wait for documents → End (documents-received)" });
    await page.getByTestId("transition-guard").fill("event.count >");
    await page.getByTestId("save-transition").click();
    await expect(page.getByTestId("inspector-errors")).toContainText("does not parse");
    await page.getByTestId("transition-guard").fill("");
    await page.getByTestId("transition-label").fill("Documents received");
    await page.getByTestId("save-transition").click();
    await expect(page.getByTestId("flow-message")).toContainText("Saved the transition");

    // Automatic layout, then validation, then publication of a workflow with errors is blocked.
    await page.getByTestId("auto-layout").click();
    await expect(page.getByTestId("flow-message")).toContainText("Arranged the nodes");
    await page.getByRole("tab", { name: /Validation/ }).click();
    await expect(page.getByTestId("flow-validation")).toBeVisible();
    await expect(page.getByTestId("flow-validation")).toContainText("UNREACHABLE_STATE");

    // Delete the extra wait node from the palette drop.
    await page.getByRole("tab", { name: /Designer/ }).click();
    await page.getByTestId("inspect-select").selectOption({ label: "Wait" });
    await page.getByTestId("delete-node").click();
    await expect(page.getByTestId("flow-node")).toHaveCount(3);

    // Everything is in the draft: a reload shows the same graph.
    await page.waitForTimeout(300);
    await page.reload();
    await expect(page.getByTestId("flow-node")).toHaveCount(3);
    await expect(page.locator(".react-flow__edge")).toHaveCount(3);
    await expect(page.locator(".react-flow__edge").filter({ hasText: "Documents received" })).toHaveCount(1);
  });

  test("on a phone the workflow is a list with an inspector, and nothing scrolls sideways", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await createProject(page, "Phone 05");
    await page.goto("/workflow");
    await page.getByTestId("new-workflow-name").fill("Phone flow");
    await page.getByTestId("create-workflow").click();
    await expect(page.getByTestId("node-list")).toBeVisible();
    await expect(page.getByTestId("flow-canvas")).toHaveCount(0);
    await expect(page.getByTestId("node-card")).toHaveCount(2);
    await page.getByTestId("add-node-kind").selectOption("wait");
    await page.getByTestId("add-node").click();
    await expect(page.getByTestId("node-card")).toHaveCount(3);
    await page.getByTestId("node-label").fill("Check papers");
    await page.getByTestId("save-node").click();
    await expect(page.getByTestId("node-list")).toContainText("Check papers");
    await page.getByTestId("connect-from").selectOption({ label: "Check papers" });
    await page.getByTestId("connect-to").selectOption({ label: "End" });
    await page.getByTestId("connect-add").click();
    await expect(page.getByTestId("node-card").filter({ hasText: "Check papers" })).toContainText("End");
    await noHorizontalScroll(page);
    await page.goto("/lab");
    await expect(page.getByTestId("lab")).toBeVisible();
    await noHorizontalScroll(page);
  });
});
