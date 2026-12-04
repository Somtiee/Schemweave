import path from "node:path";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { exportProject } from "../../src/core/port/export";
import { gardenDoc } from "../fixtures/phase06/garden";

const TAGS = ["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"];

async function tab(page: Page, name: string) {
  await page.getByRole("tab", { name }).click();
}
const studioRow = (page: Page, rowId: string, fieldTestId: string, text: string): Locator => page.locator(`[data-testid="${rowId}"]`).filter({ has: page.locator(`[data-testid="${fieldTestId}"]`).filter({ hasText: new RegExp(`^${text}$`) }) });
const role = (page: Page, name: string) => page.getByTestId("acting-role").selectOption(name);
const nav = async (page: Page, title: string) => {
  if (await page.getByTestId("app-menu-toggle").isVisible()) {
    if ((await page.getByTestId("app-menu-toggle").getAttribute("aria-expanded")) !== "true") await page.getByTestId("app-menu-toggle").click();
  }
  await page.getByTestId("app-nav").getByRole("link", { name: title, exact: true }).click();
};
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
async function axe(page: Page, label: string) {
  const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  expect(results.violations.map((v) => `${label} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

const VENUES: Array<[string, string, string, string, string, string]> = [
  ["VEN-1", "Harbour Hall", "Harbour", "200", "85.50", "2020-01-10"],
  ["VEN-2", "Campus Studio", "Campus", "40", "30", "2020-02-10"],
  ["VEN-3", "Old Barn", "Campus", "25", "10", ""],
  ["VEN-4", "Dock Loft", "Harbour", "120", "60", "2020-03-10"],
  ["VEN-5", "Town Atrium", "Downtown", "300", "150", "2020-04-10"],
  ["VEN-6", "Garden Room", "Downtown", "60", "45", ""],
  ["VEN-7", "Rooftop", "Downtown", "90", "70", ""],
];

async function createVenue(page: Page, v: (typeof VENUES)[number]) {
  await page.getByTestId("new-record").click();
  await page.getByTestId("field-Code").fill(v[0]);
  await page.getByTestId("field-Name").fill(v[1]);
  await page.getByTestId("field-Area").selectOption(v[2]);
  await page.getByTestId("field-Capacity").fill(v[3]);
  await page.getByTestId("field-Hourly rate").fill(v[4]);
  if (v[5]) await page.getByTestId("field-Next inspection").fill(v[5]);
  await page.getByTestId("form-submit").click();
  await expect(page.getByTestId("record-detail")).toBeVisible();
  await expect(page.getByTestId("value-Code")).toHaveText(v[0]);
  await page.getByTestId("back-to-list").click();
}

test.describe("Phase 06: generated applications, analytics and publishing", () => {
  test.setTimeout(600_000);

  test("studio to published application to analytics, for the venue model", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });

    await test.step("create the venue project and generate the application in the studio", async () => {
      await page.goto("/projects/new");
      await page.getByTestId("create-sample-venues").click();
      await expect(page).toHaveURL(/\/workspace$/);
      await page.goto("/studio");
      await expect(page.getByTestId("builder-banner")).toContainText("Builder");
      await expect(page.getByTestId("app-config-state")).toContainText("derived from the model, not saved yet");
      await page.getByTestId("generate-app").click();
      await expect(page.getByTestId("studio-message")).toContainText("Generated the application");
      await expect(page.getByTestId("app-config-state")).toContainText("saved in the draft");
      await expect(page.getByTestId("page-row")).toHaveCount(6);
    });

    await test.step("pages and navigation: add a cards page, rename, reorder, hide, restrict", async () => {
      await page.getByTestId("new-page-kind").selectOption("records");
      await page.getByTestId("new-page-entity").selectOption({ label: "Venue" });
      await page.getByTestId("new-page-title").fill("Roster");
      await page.getByTestId("add-page").click();
      await expect(page.getByTestId("page-row")).toHaveCount(7);
      const roster = page.getByTestId("page-row").nth(6);
      await expect(roster.getByTestId("page-title")).toHaveValue("Roster");
      await roster.getByTestId("page-layout").selectOption("cards");
      await expect(page.getByTestId("studio-message")).toContainText("Changed the layout");
      await roster.getByTestId("move-up").click();
      await expect(page.getByTestId("studio-message")).toContainText("Moved the page up");
      // A page restricted to one role is not shown to the others.
      // The roster is for administrators only (the first role listed).
      const rosterNow = page.getByTestId("page-row").nth(5);
      await expect(rosterNow.getByTestId("page-title")).toHaveValue("Roster");
      // The checkbox is controlled by the saved configuration, so it settles after the write rather than at the click.
      await rosterNow.getByTestId("page-role").first().click();
      await expect(page.getByTestId("studio-message")).toContainText("Changed who sees the page");
      await expect(page.getByTestId("page-row").nth(5).getByTestId("page-role").first()).toBeChecked();
      // An application needs a page: the last one cannot be removed, others can.
      await page.getByTestId("new-page-title").fill("Scratch");
      await page.getByTestId("add-page").click();
      await expect(page.getByTestId("page-row")).toHaveCount(8);
      await page.getByRole("button", { name: "Remove page Scratch" }).click();
      await expect(page.getByTestId("page-row")).toHaveCount(7);
    });

    await test.step("forms: label, help, limits, hiding, required", async () => {
      await tab(page, "Forms");
      await page.getByTestId("form-entity").selectOption({ label: "Booking" });
      const organizer = studioRow(page, "input-row", "input-field", "Organizer");
      await organizer.getByTestId("input-label").fill("Organizer name");
      await organizer.getByTestId("input-help").fill("The person or club booking");
      await organizer.getByTestId("save-input").click();
      await expect(page.getByTestId("studio-message")).toContainText("Saved Organizer");
      const hours = studioRow(page, "input-row", "input-field", "Hours");
      await hours.getByTestId("input-max").fill("10");
      await hours.getByTestId("save-input").click();
      await expect(page.getByTestId("studio-message")).toContainText("Saved Hours");
      // A required field with no default cannot be hidden: no record could ever be saved.
      await hours.getByTestId("input-hidden").click();
      await expect(page.getByTestId("studio-errors")).toContainText("required and has no default value");
      const state = studioRow(page, "input-row", "input-field", "Status");
      await state.getByTestId("input-hidden").click();
      await expect(page.getByTestId("studio-message")).toContainText("Status is now hidden");
      await studioRow(page, "input-row", "input-field", "Quote").getByTestId("move-up").click();
      await expect(page.getByTestId("studio-message")).toContainText("Moved Quote up");
      await page.getByTestId("form-title").fill("Request a booking");
      await page.getByTestId("form-submit-label").fill("Send the request");
      await page.getByTestId("save-form").click();
      await expect(page.getByTestId("studio-message")).toContainText("Saved the form");
    });

    await test.step("tables: columns, headings, page size, sort", async () => {
      await tab(page, "Tables");
      await page.getByTestId("table-entity").selectOption({ label: "Venue" });
      await page.getByTestId("table-page-size").selectOption("5");
      await page.getByTestId("table-sort-field").selectOption({ label: "Capacity" });
      await page.getByTestId("table-sort-direction").selectOption("desc");
      await expect(page.getByTestId("studio-message")).toContainText("Saved the sort order");
      const rate = studioRow(page, "column-row", "column-field", "Hourly rate");
      await rate.getByTestId("column-label").fill("Rate per hour");
      await rate.getByTestId("save-column").click();
      await expect(page.getByTestId("studio-message")).toContainText("Saved the heading of Hourly rate");
    });

    await test.step("dashboard metrics: an alert and due dates", async () => {
      await tab(page, "Dashboard metrics");
      await page.getByTestId("widget-kind").selectOption("lowStock");
      await page.getByTestId("widget-entity").selectOption({ label: "Venue" });
      await page.getByTestId("widget-field").selectOption({ label: "Capacity" });
      await page.getByTestId("widget-threshold").fill("50");
      await page.getByTestId("widget-title").fill("Small venues");
      await page.getByTestId("add-widget").click();
      await expect(page.getByTestId("studio-message")).toContainText("Added the metric");
      await page.getByTestId("widget-kind").selectOption("dueDates");
      await page.getByTestId("widget-entity").selectOption({ label: "Venue" });
      await page.getByTestId("widget-date").selectOption({ label: "Next inspection" });
      await page.getByTestId("widget-days").fill("90");
      await page.getByTestId("widget-title").fill("Inspections");
      await page.getByTestId("add-widget").click();
      await expect(page.getByTestId("widget-row")).toHaveCount(11);
      // A sum of a text field is not a metric: the button stays disabled and says why.
      await page.getByTestId("widget-kind").selectOption("groupedTotal");
      await expect(page.getByTestId("add-widget")).toBeDisabled();
      await expect(page.getByTestId("widget-hint")).toContainText("Choose the field to group by");
    });

    await test.step("roles: a labelled local simulation, a custom role", async () => {
      await tab(page, "Roles");
      await expect(page.getByTestId("roles-notice")).toContainText("Roles are a local simulation");
      await expect(page.getByTestId("roles-notice")).toContainText("not accounts, sign-in or security");
      await page.getByTestId("new-role-name").fill("Auditor");
      await page.getByTestId("add-role").click();
      const auditor = page.getByTestId("role-row").filter({ has: page.getByTestId("role-name").getByText("Auditor", { exact: true }) });
      await auditor.getByTestId("access-Booking-read").click();
      await expect(page.getByTestId("studio-message")).toContainText("Changed the access of Auditor");
      await page.getByRole("button", { name: "Remove role Manager" }).click();
      await expect(page.getByTestId("studio-errors")).toContainText("used by Booking approval");
    });

    await test.step("branding and theme, then the preview at desktop and phone width", async () => {
      await tab(page, "Branding and theme");
      await page.getByTestId("brand-name").fill("Venue Desk");
      await page.getByTestId("brand-tagline").fill("Book community spaces");
      await page.getByTestId("brand-logo").fill("VD");
      await page.getByTestId("save-branding").click();
      await expect(page.getByTestId("studio-message")).toContainText("Saved the branding");
      await page.getByTestId("brand-accent").selectOption("teal");
      await expect(page.getByTestId("studio-message")).toContainText("Changed the accent color");
      await tab(page, "Preview");
      await page.getByTestId("preview-mobile").click();
      const frame = page.frameLocator('[data-testid="preview-frame"]');
      await expect(frame.getByTestId("app-name")).toHaveText("Venue Desk");
      await expect(frame.getByTestId("app-runtime")).toHaveAttribute("data-mode", "draft");
      const handle = await page.getByTestId("preview-frame").elementHandle();
      const inner = await handle?.contentFrame();
      expect(inner).toBeTruthy();
      expect(await inner!.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      expect(await inner!.evaluate(() => window.innerWidth)).toBe(390);
      await page.getByTestId("preview-desktop").click();
      await expect(page.frameLocator('[data-testid="preview-frame"]').getByTestId("app-nav")).toBeVisible();
    });

    await test.step("publish: checks, a version, activation, a portable export, and the honest notice", async () => {
      await page.goto("/publish");
      await expect(page.locator('[data-testid="preflight-check"][data-status="pass"]')).toHaveCount(5);
      await expect(page.getByTestId("preflight-summary")).toContainText("can be published");
      await expect(page.getByTestId("no-versions")).toBeVisible();
      await page.getByTestId("publish-summary").fill("First release of Venue Desk");
      await page.getByTestId("publish").click();
      await expect(page.getByTestId("publish-message")).toContainText("Published version 1");
      await expect(page.getByTestId("version-row")).toHaveCount(1);
      await page.getByTestId("activate").click();
      await expect(page.getByTestId("publish-message")).toContainText("Version 1 is now the active version");
      await expect(page.getByTestId("active-badge")).toBeVisible();
      const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-version").click()]);
      const file = path.join(mkdtempSync(path.join(tmpdir(), "sw-p6-")), "v1.json");
      await download.saveAs(file);
      const text = readFileSync(file, "utf8");
      expect((JSON.parse(text) as { packageFormat: string }).packageFormat).toBe("schemweave-package");
      expect(text).not.toContain("operationalRecords");
      await expect(page.getByTestId("local-notice")).toContainText("stored in this browser only");
      await expect(page.getByTestId("local-notice")).toContainText("There is no share link");
      await expect(page.getByTestId("deferred-hosting")).toContainText("Deferred");
      await expect(page.getByTestId("deferred-hosting")).toContainText("real sign-in");
      // A second publication is a new version; the first stays.
      await page.getByTestId("publish-summary").fill("No change");
      await page.getByTestId("publish").click();
      await expect(page.getByTestId("version-row")).toHaveCount(2);
      await expect(page.locator('[data-testid="version-row"][data-active="yes"]')).toHaveCount(1);
    });

    await test.step("the application: its own frame, the active version, the local role simulation", async () => {
      await page.goto("/runtime");
      await expect(page.getByTestId("app-name")).toHaveText("Venue Desk");
      await expect(page.getByTestId("app-runtime")).toHaveAttribute("data-accent", "teal");
      await expect(page.getByTestId("role-simulation-notice")).toContainText("not sign-in, access control or data security");
      await expect(page.getByTestId("source-banner")).toContainText("Running published version 1 (active)");
      // The builder's own navigation is not part of the application.
      await expect(page.getByTestId("topbar")).toHaveCount(0);
      await expect(page.getByTestId("app-nav").getByRole("link")).toHaveText(["Overview", "Venue", "Booking", "Approvals", "Activity", "Roster", "Reports"]);
    });

    await test.step("create, validate, search, filter, sort, paginate, edit, delete and reload venues", async () => {
      await nav(page, "Venue");
      await expect(page.getByText("No Venue records yet")).toBeVisible();
      // Invalid entries are refused next to their fields and kept.
      await page.getByTestId("new-record").click();
      await page.getByTestId("field-Name").fill("Bad Hall");
      await page.getByTestId("field-Capacity").fill("0");
      await page.getByTestId("form-submit").click();
      await expect(page.getByTestId("form-error")).toContainText("The record was not saved");
      await expect(page.getByTestId("field-error").filter({ hasText: "Capacity must be at least 1" })).toBeVisible();
      await expect(page.getByTestId("field-error").filter({ hasText: "Area is required" })).toBeVisible();
      await expect(page.getByTestId("field-Name")).toHaveValue("Bad Hall");
      await page.getByTestId("form-cancel").click();
      for (const v of VENUES) await createVenue(page, v);
      await expect(page.getByTestId("record-total")).toHaveText("7 records");
      // Sorted by capacity, highest first, five to a page (set in the studio).
      await expect(page.getByTestId("record-row")).toHaveCount(5);
      await expect(page.getByTestId("record-row").first()).toContainText("VEN-5");
      await expect(page.getByTestId("page-info")).toHaveText("Page 1 of 2");
      await page.getByTestId("page-next").click();
      await expect(page.getByTestId("record-row")).toHaveCount(2);
      await expect(page.getByTestId("page-info")).toHaveText("Page 2 of 2");
      await expect(page.locator("th", { hasText: "Rate per hour" })).toBeVisible();
      // Search, filter, sort.
      await page.getByTestId("search").fill("harbour");
      await expect(page.getByTestId("record-total")).toHaveText("2 records");
      await page.getByTestId("search").fill("");
      await page.getByTestId("filter-field").selectOption("Area");
      await page.getByTestId("filter-value").selectOption("Campus");
      await page.getByTestId("filter-add").click();
      await expect(page.getByTestId("record-total")).toHaveText("2 records");
      await expect(page.getByTestId("filter-chip")).toHaveCount(1);
      await page.getByTestId("filter-chip").click();
      await expect(page.getByTestId("record-total")).toHaveText("7 records");
      await page.getByTestId("search").fill("no such venue");
      await expect(page.getByText("No record matches")).toBeVisible();
      await page.getByTestId("clear-filters").click();
      await page.getByTestId("sort-Name").click();
      await expect(page.locator("th", { hasText: "Name" })).toHaveAttribute("aria-sort", "ascending");
      await expect(page.getByTestId("record-row").first()).toContainText("Campus Studio");
      await page.getByTestId("sort-Name").click();
      await expect(page.locator("th", { hasText: "Name" })).toHaveAttribute("aria-sort", "descending");
      // A duplicate key is refused.
      await page.getByTestId("new-record").click();
      await page.getByTestId("field-Code").fill("VEN-1");
      await page.getByTestId("field-Name").fill("Twin");
      await page.getByTestId("field-Area").selectOption("Campus");
      await page.getByTestId("field-Capacity").fill("10");
      await page.getByTestId("field-Hourly rate").fill("1");
      await page.getByTestId("form-submit").click();
      await expect(page.getByTestId("field-error").filter({ hasText: "is already used by another Venue record" })).toBeVisible();
      await page.getByTestId("form-cancel").click();
      // Edit, and the change survives a reload.
      await page.getByTestId("search").fill("VEN-1");
      await expect(page.getByTestId("record-total")).toHaveText("1 record");
      await page.getByTestId("open-record").first().click();
      await page.getByTestId("edit-record").click();
      await page.getByTestId("field-Name").fill("Harbour Hall East");
      await page.getByTestId("form-submit").click();
      await expect(page.getByTestId("value-Name")).toHaveText("Harbour Hall East");
      await page.reload();
      await nav(page, "Venue");
      await page.getByTestId("search").fill("East");
      await expect(page.getByTestId("record-total")).toHaveText("1 record");
      // Delete asks for confirmation.
      await page.getByTestId("search").fill("VEN-7");
      await expect(page.getByTestId("record-total")).toHaveText("1 record");
      await page.getByTestId("open-record").first().click();
      await page.getByTestId("delete-record").click();
      await expect(page.getByTestId("delete-dialog")).toContainText("cannot be undone");
      await page.getByRole("button", { name: "Keep it" }).click();
      await expect(page.getByTestId("record-detail")).toBeVisible();
      await page.getByTestId("delete-record").click();
      await page.getByTestId("confirm-delete").click();
      await expect(page.getByTestId("app-flash")).toContainText("Deleted Rooftop");
      await page.getByTestId("search").fill("");
      await expect(page.getByTestId("record-total")).toHaveText("6 records");
    });

    await test.step("the cards layout page shows the same venues", async () => {
      await nav(page, "Roster");
      // Six venues, five to a page: the page size set for the table applies to the cards too.
      await expect(page.getByTestId("record-total")).toHaveText("6 records");
      await expect(page.getByTestId("record-card")).toHaveCount(5);
      await page.getByTestId("page-next").click();
      await expect(page.getByTestId("record-card")).toHaveCount(1);
    });

    await test.step("roles change what the application allows", async () => {
      await role(page, "Viewer");
      await nav(page, "Venue");
      await expect(page.getByTestId("new-record")).toHaveCount(0);
      await page.getByTestId("open-record").first().click();
      await expect(page.getByTestId("edit-record")).toHaveCount(0);
      await expect(page.getByTestId("delete-record")).toHaveCount(0);
      await expect(page.getByTestId("app-nav").getByRole("link", { name: "Roster" })).toHaveCount(0);
      await nav(page, "Reports");
      await expect(page.getByText("Viewer cannot open reports")).toBeVisible();
      await role(page, "Organizer");
      await nav(page, "Venue");
      await expect(page.getByTestId("new-record")).toHaveCount(0);
      await nav(page, "Booking");
      await expect(page.getByTestId("new-record")).toBeVisible();
      await role(page, "Administrator");
    });

    await test.step("bookings start the workflow: validation, relationships, approval, rejection", async () => {
      await role(page, "Organizer");
      await nav(page, "Booking");
      const fill = async (hours: string, organizer: string, venue = "VEN-1") => {
        await page.getByTestId("new-record").click();
        await expect(page.getByRole("heading", { name: "Request a booking" })).toBeVisible();
        await page.getByTestId("field-Venue").selectOption(venue);
        await page.getByTestId("field-Organizer").fill(organizer);
        await page.getByTestId("field-Event date").fill("2030-05-01");
        await page.getByTestId("field-Hours").fill(hours);
        await page.getByTestId("field-Quote").fill("340.00");
      };
      await expect(page.getByText("The person or club booking")).toHaveCount(0);
      await fill("11", "Ana");
      await expect(page.getByText("The person or club booking")).toBeVisible();
      await expect(page.getByLabel("Organizer name")).toBeVisible();
      await page.getByRole("button", { name: "Send the request" }).click();
      await expect(page.getByTestId("field-error").filter({ hasText: "Hours must be at most 10" })).toBeVisible();
      await page.getByTestId("field-Hours").fill("4");
      await page.getByTestId("form-submit").click();
      await expect(page.getByTestId("record-detail")).toBeVisible();
      await expect(page.getByTestId("workflow-state")).toHaveText("Manager review");
      await expect(page.getByTestId("locked-note")).toContainText("belongs to a workflow");
      await expect(page.getByTestId("workflow-history")).toContainText("submit");
      await page.getByTestId("back-to-list").click();
      await fill("10", "Bo");
      await page.getByTestId("form-submit").click();
      await expect(page.getByTestId("workflow-state")).toHaveText("Manager review");
      await page.getByTestId("back-to-list").click();
      await expect(page.getByTestId("record-total")).toHaveText("2 records");

      // The manager approves both; the long booking needs the director as well.
      await role(page, "Manager");
      await nav(page, "Approvals");
      await expect(page.getByTestId("queue-heading")).toHaveText("Waiting for Manager (2)");
      await page.getByTestId("approval-item").first().getByTestId("event-approve").click();
      await expect(page.getByTestId("app-flash")).toContainText("Approve done");
      await expect(page.getByTestId("queue-heading")).toHaveText("Waiting for Manager (1)");
      await page.getByTestId("approval-item").first().getByTestId("event-approve").click();
      await expect(page.getByTestId("queue-empty")).toBeVisible();
      await expect(page.getByTestId("approval-others")).toContainText("waiting for Director");
      await role(page, "Director");
      await expect(page.getByTestId("queue-heading")).toHaveText("Waiting for Director (1)");
      await page.getByTestId("approval-item").first().getByTestId("event-reject").click();
      await page.getByTestId("confirm-event").click();
      await expect(page.getByTestId("app-flash")).toContainText("Reject done");
      await expect(page.getByTestId("approval-finished")).toContainText("rejected");
      await expect(page.getByTestId("approval-finished")).toContainText("completed");

      // The record status followed the workflow, and the rejected request cannot be approved afterwards.
      await role(page, "Administrator");
      await nav(page, "Booking");
      await expect(page.getByTestId("record-rows")).toContainText("Confirmed");
      await expect(page.getByTestId("record-rows")).toContainText("Declined");
      await expect(page.getByTestId("row-state").filter({ hasText: "Declined" })).toBeVisible();
    });

    await test.step("a venue with bookings cannot be deleted, and the reason is shown", async () => {
      await nav(page, "Venue");
      // The acting role is restored after the first render and remounts the list, which clears the search box on a slow
      // machine. Retry the typing until the list has settled instead of assuming the first keystrokes survive.
      await expect(async () => {
        await page.getByTestId("search").fill("VEN-1");
        await expect(page.getByTestId("record-total")).toHaveText("1 record", { timeout: 4000 });
      }).toPass({ timeout: 30_000 });
      await page.getByTestId("open-record").first().click();
      await page.getByTestId("delete-record").click();
      await expect(page.getByTestId("delete-blocked")).toContainText("2 Booking records (through Venue)");
      await expect(page.getByTestId("confirm-delete")).toBeDisabled();
      await page.getByRole("button", { name: "Keep it" }).click();
    });

    await test.step("activity, dashboard and reports show what really happened", async () => {
      await nav(page, "Activity");
      await expect(page.getByTestId("activity-row").first()).toBeVisible();
      await page.getByTestId("activity-search").fill("WORKFLOW_COMPLETED");
      await expect(page.getByTestId("activity-row")).toHaveCount(1);
      await page.getByTestId("activity-search").fill("RECORD_DELETED");
      await expect(page.getByTestId("activity-row")).toHaveCount(1);
      await nav(page, "Overview");
      const widget = (title: string) => page.getByTestId("widget").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
      await expect(widget("Booking records").getByTestId("widget-value")).toHaveText("2");
      await expect(widget("Venue records").getByTestId("widget-value")).toHaveText("6");
      await expect(widget("Booking approval completion").getByTestId("widget-value")).toHaveText("50.0%");
      await expect(widget("Pending Booking approval").getByTestId("widget-value")).toHaveText("0");
      await expect(widget("Small venues").getByTestId("widget-rows")).toContainText("Old Barn");
      await expect(widget("Small venues").getByTestId("widget-rows")).toContainText("Campus Studio");
      await expect(widget("Inspections").getByTestId("widget-rows")).toContainText("Overdue by");
      await expect(widget("Booking by Status").getByTestId("chart")).toBeVisible();
      await expect(widget("Total Hours by Status")).toContainText("Show the values");
      await nav(page, "Reports");
      await page.getByTestId("range-from").fill("2026-03-10");
      await page.getByTestId("range-to").fill("2026-03-01");
      await page.getByTestId("range-apply").click();
      await expect(page.getByTestId("range-error")).toContainText("INVALID_DATE_RANGE");
      await expect(page.getByTestId("range-current")).toHaveText("Showing all records.");
      const [csv] = await Promise.all([page.waitForEvent("download"), page.locator('[data-testid="export-entity"][data-entity="Booking"]').click()]);
      const file = path.join(mkdtempSync(path.join(tmpdir(), "sw-p6-")), "bookings.csv");
      await csv.saveAs(file);
      const lines = readFileSync(file, "utf8").split("\r\n").filter(Boolean);
      expect(lines).toHaveLength(3);
      expect(lines[0]).toBe("Reference,Venue,Organizer,Event date,Hours,Quote,Status");
      expect(lines.slice(1).map((l) => l.split(",").slice(2, 3)[0]).sort()).toEqual(["Ana", "Bo"]);
    });

    await test.step("everything is still there after a reload", async () => {
      await page.reload();
      await nav(page, "Booking");
      await expect(page.getByTestId("record-total")).toHaveText("2 records");
      await expect(page.getByTestId("record-rows")).toContainText("Declined");
      await nav(page, "Venue");
      await expect(page.getByTestId("record-total")).toHaveText("6 records");
    });

    await test.step("analytics in the builder follow the same records and update after a change", async () => {
      await page.goto("/analytics");
      await expect(page.getByTestId("records-total")).toContainText("8 operational records, 2 workflow instances");
      const widget = (title: string) => page.getByTestId("widget").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
      await expect(widget("Booking records").getByTestId("widget-value")).toHaveText("2");
      await page.goto("/runtime");
      await nav(page, "Venue");
      await createVenue(page, ["VEN-8", "Late Hall", "Campus", "75", "20", ""]);
      await page.goto("/analytics");
      await expect(page.getByTestId("records-total")).toContainText("9 operational records");
      await expect(widget("Venue records").getByTestId("widget-value")).toHaveText("7");
    });

    await test.step("accessibility of the application, the studio, publishing and analytics, light and dark", async () => {
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto("/runtime");
        await expect(page.getByTestId("app-name")).toBeVisible();
        for (const title of ["Overview", "Venue", "Booking", "Approvals", "Activity", "Reports"]) {
          await nav(page, title);
          await expect(page.getByTestId("app-main")).toBeVisible();
          await axe(page, `${scheme} runtime ${title}`);
        }
        for (const route of ["/studio", "/publish", "/analytics"]) {
          await page.goto(route);
          await expect(page.locator("main h1")).toBeVisible();
          await axe(page, `${scheme} ${route}`);
        }
      }
    });
  });

  test("a different model, imported as a package, becomes a working application with no code of its own", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const out = await exportProject(gardenDoc());
    if (!out.ok) throw new Error("the fixture does not export");
    const file = path.join(mkdtempSync(path.join(tmpdir(), "sw-p6-")), "garden.json");
    writeFileSync(file, out.text);

    await page.goto("/port");
    await page.getByTestId("import-file").setInputFiles(file);
    await expect(page.getByTestId("import-success")).toContainText("Imported as project Allotment gardens (synthetic)");
    await page.goto("/studio");
    await page.getByTestId("generate-app").click();
    await expect(page.getByTestId("app-config-state")).toContainText("saved in the draft");
    await expect(page.getByTestId("page-row")).toHaveCount(7);
    await page.goto("/publish");
    await expect(page.locator('[data-testid="preflight-check"][data-status="pass"]')).toHaveCount(5);
    await page.getByTestId("publish-summary").fill("Garden allocation");
    await page.getByTestId("publish").click();
    await expect(page.getByTestId("publish-message")).toContainText("Published version 1");
    await page.getByTestId("activate").click();
    await expect(page.getByTestId("active-badge")).toBeVisible();

    await page.goto("/runtime");
    await expect(page.getByTestId("app-name")).toHaveText("Allotment gardens (synthetic)");
    await expect(page.getByTestId("app-nav").getByRole("link")).toHaveText(["Overview", "Plot", "Gardener", "Allocation", "Approvals", "Activity", "Reports"]);
    await role(page, "Coordinator");
    await nav(page, "Plot");
    for (const [code, bed, area, water] of [["A1", "Raised", "12.5", "2026-04-01"], ["A2", "Ground", "30", ""], ["B1", "Container", "4.25", "2026-05-01"]]) {
      await page.getByTestId("new-record").click();
      await page.getByTestId("field-Plot code").fill(code!);
      await page.getByTestId("field-Bed type").selectOption(bed!);
      await page.getByTestId("field-Area m2").fill(area!);
      if (water) await page.getByTestId("field-Water check due").fill(water);
      await page.getByTestId("form-submit").click();
      await page.getByTestId("back-to-list").click();
    }
    await expect(page.getByTestId("record-total")).toHaveText("3 records");
    await nav(page, "Gardener");
    await page.getByTestId("new-record").click();
    await page.getByTestId("field-Member number").fill("M-1");
    await page.getByTestId("field-Full name").fill("Rosa Field");
    await page.getByTestId("field-Email").fill("not an email");
    await page.getByTestId("form-submit").click();
    await expect(page.getByTestId("field-error").filter({ hasText: "Email must be an email address" })).toBeVisible();
    await page.getByTestId("field-Email").fill("rosa@example.test");
    await page.getByTestId("form-submit").click();
    await page.getByTestId("back-to-list").click();

    await role(page, "Applicant");
    await nav(page, "Allocation");
    await page.getByTestId("new-record").click();
    await page.getByTestId("field-Plot").selectOption("A1");
    await page.getByTestId("field-Gardener").selectOption("M-1");
    await page.getByTestId("field-Season").selectOption("Summer");
    await page.getByTestId("field-Fee").fill("45.50");
    await page.getByTestId("form-submit").click();
    await expect(page.getByTestId("workflow-state")).toHaveText("Warden review");
    await page.getByTestId("back-to-list").click();
    await role(page, "Warden");
    await nav(page, "Approvals");
    await page.getByTestId("approval-item").first().getByTestId("event-approve").click();
    await expect(page.getByTestId("app-flash")).toContainText("Approve done");
    await role(page, "Coordinator");
    await nav(page, "Allocation");
    await expect(page.getByTestId("record-rows")).toContainText("Approved");
    // A plot with an allocation cannot be deleted.
    await nav(page, "Plot");
    await page.getByTestId("search").fill("A1");
    await page.getByTestId("open-record").first().click();
    await page.getByTestId("delete-record").click();
    await expect(page.getByTestId("delete-blocked")).toContainText("1 Allocation record (through Plot)");
    await page.getByRole("button", { name: "Keep it" }).click();

    await nav(page, "Overview");
    const widget = (title: string) => page.getByTestId("widget").filter({ has: page.getByRole("heading", { name: title, exact: true }) });
    await expect(widget("Plot records").getByTestId("widget-value")).toHaveText("3");
    await expect(widget("Gardener records").getByTestId("widget-value")).toHaveText("1");
    await expect(widget("Allocation approval completion").getByTestId("widget-value")).toHaveText("100.0%");
    await expect(widget("Allocation by Season").getByTestId("chart")).toBeVisible();
    await expect(widget("Total Fee by Season")).toContainText("45.5");
    await page.reload();
    await nav(page, "Allocation");
    await expect(page.getByTestId("record-total")).toHaveText("1 record");
    await expect(page.getByTestId("record-rows")).toContainText("Approved");
  });

  test("on a phone the application, the studio and the publishing page fit, and a record can be created", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/projects/new");
    await page.getByTestId("create-sample-venues").click();
    await expect(page).toHaveURL(/\/workspace$/);
    await page.goto("/studio");
    await page.getByTestId("generate-app").click();
    await expect(page.getByTestId("app-config-state")).toContainText("saved in the draft");
    await noHorizontalScroll(page);
    await tab(page, "Forms");
    await noHorizontalScroll(page);
    await tab(page, "Preview");
    await page.getByTestId("preview-mobile").click();
    await noHorizontalScroll(page);
    await page.goto("/publish");
    await noHorizontalScroll(page);
    await page.getByTestId("publish-summary").fill("Phone release");
    await page.getByTestId("publish").click();
    await expect(page.getByTestId("publish-message")).toContainText("Published version 1");
    await page.getByTestId("activate").click();
    await noHorizontalScroll(page);

    await page.goto("/runtime");
    await expect(page.getByTestId("app-name")).toBeVisible();
    // The menu is closed on a phone and opens with its button.
    await expect(page.getByTestId("app-nav")).toBeHidden();
    await page.getByTestId("app-menu-toggle").click();
    await expect(page.getByTestId("app-nav")).toBeVisible();
    await noHorizontalScroll(page);
    await page.getByTestId("app-nav").getByRole("link", { name: "Venue", exact: true }).click();
    await expect(page.getByTestId("app-nav")).toBeHidden();
    await page.getByTestId("new-record").click();
    await page.getByTestId("field-Name").fill("Phone Hall");
    await page.getByTestId("field-Area").selectOption("Downtown");
    await page.getByTestId("field-Capacity").fill("50");
    await page.getByTestId("field-Hourly rate").fill("20");
    await page.getByTestId("form-submit").click();
    await expect(page.getByTestId("record-detail")).toBeVisible();
    await noHorizontalScroll(page);
    await page.getByTestId("back-to-list").click();
    await expect(page.getByTestId("record-total")).toHaveText("1 record");
    await noHorizontalScroll(page);
    for (const title of ["Overview", "Booking", "Approvals", "Activity"]) {
      await page.getByTestId("app-menu-toggle").click();
      await page.getByTestId("app-nav").getByRole("link", { name: title, exact: true }).click();
      await expect(page.getByTestId("app-main")).toBeVisible();
      await noHorizontalScroll(page);
    }
    await axe(page, "phone runtime");
  });
});
