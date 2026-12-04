import { describe, expect, it } from "vitest";
import { fc } from "../../support/fc-config";
import { csvCell, toCsv } from "../../../src/core/insights/csv";
import { addDays, daysBetween, localDay, validateRange } from "../../../src/core/insights/range";
import { computeWidget, resultTable, timeInState, widgetProblem, type InsightsContext, type InstanceLite, type WidgetResult } from "../../../src/core/insights/widgets";
import type { DashboardWidget } from "../../../src/core/weavespec/schema";
import { expectCoverage } from "../../support/coverage";
import { NOW, row, venueDoc } from "./support";

expectCoverage("INVALID_DATE_RANGE", "validation");

const doc = venueDoc();
const w = (x: Partial<DashboardWidget> & Pick<DashboardWidget, "kind" | "entityId">): DashboardWidget => ({ id: "w", ...x });

const bookings = [
  row("ent-booking", "b1", { Reference: "B1", Venue: "VEN-1", Organizer: "Ana", Hours: "4", Quote: "0.1", Status: "Confirmed", "Event date": { kind: "date", iso: "2026-03-12" } }, "2026-03-10T10:00:00.000Z"),
  row("ent-booking", "b2", { Reference: "B2", Venue: "VEN-1", Organizer: "Bo", Hours: "9", Quote: "0.2", Status: "Confirmed", "Event date": { kind: "date", iso: "2026-03-09" } }, "2026-03-10T12:00:00.000Z"),
  row("ent-booking", "b3", { Reference: "B3", Venue: "VEN-2", Organizer: "Cy", Hours: "2", Quote: "1000.005", Status: "Declined", "Event date": { kind: "date", iso: "2026-03-10" } }, "2026-03-12T09:00:00.000Z"),
  row("ent-booking", "b4", { Reference: "B4", Venue: "VEN-2", Organizer: "Di", Hours: "6", Quote: "12", Status: "Requested", "Event date": null }, "2026-03-14T09:00:00.000Z"),
];
const venues = [
  row("ent-venue", "v1", { Code: "VEN-1", Name: "Harbour Hall", Area: "Harbour", Capacity: "200", "Hourly rate": "85.5", "Next inspection": { kind: "date", iso: "2026-03-08" } }, "2026-03-01T10:00:00.000Z"),
  row("ent-venue", "v2", { Code: "VEN-2", Name: "Campus Studio", Area: "Campus", Capacity: "40", "Hourly rate": "30", "Next inspection": { kind: "date", iso: "2026-03-20" } }, "2026-03-02T10:00:00.000Z"),
  row("ent-venue", "v3", { Code: "VEN-3", Name: "Old Barn", Area: "Campus", Capacity: "5", "Hourly rate": "10", "Next inspection": { kind: "date", iso: "2027-01-01" } }, "2026-03-03T10:00:00.000Z"),
];
const hist = (at: string[], states: string[]): InstanceLite["history"] => at.map((a, i) => ({ at: a, from: states[i]!, to: states[i + 1]!, automatic: false, event: "x" }));
const instances: InstanceLite[] = [
  { id: "i1", workflowId: "wf-booking", recordId: "b1", state: "st-confirmed", status: "completed", createdAt: "2026-03-10T10:00:00.000Z", updatedAt: "2026-03-10T14:00:00.000Z", history: hist(["2026-03-10T10:00:00.000Z", "2026-03-10T12:00:00.000Z"], ["st-submit", "st-manager", "st-confirmed"]) },
  { id: "i2", workflowId: "wf-booking", recordId: "b3", state: "st-declined", status: "rejected", createdAt: "2026-03-12T09:00:00.000Z", updatedAt: "2026-03-12T10:30:00.000Z", history: [] },
  { id: "i3", workflowId: "wf-booking", recordId: "b4", state: "st-manager", status: "active", createdAt: "2026-03-14T09:00:00.000Z", updatedAt: "2026-03-14T09:00:00.000Z", history: [] },
  { id: "i4", workflowId: "wf-booking", recordId: "b5", state: "st-manager", status: "active", createdAt: "2026-03-14T10:00:00.000Z", updatedAt: "2026-03-14T10:00:00.000Z", history: [] },
];
const ctx = (over: Partial<InsightsContext> = {}): InsightsContext => ({ doc, data: { records: [...venues, ...bookings], instances, audit: [] }, range: {}, tzOffsetMinutes: 0, today: "2026-03-10", ...over });
const run = (x: Parameters<typeof w>[0], c = ctx()): WidgetResult => computeWidget(w(x), c);

describe("WeaveInsights metrics come from the records, exactly", () => {
  it("counts records, within a local-day range, and follows the browser's time zone", () => {
    expect(run({ kind: "recordCount", entityId: "ent-booking" })).toMatchObject({ kind: "number", value: "4" });
    expect(run({ kind: "recordCount", entityId: "ent-booking" }, ctx({ range: { from: "2026-03-11" } }))).toMatchObject({ value: "2" });
    expect(run({ kind: "recordCount", entityId: "ent-booking" }, ctx({ range: { to: "2026-03-10" } }))).toMatchObject({ value: "2" });
    // 23:30 UTC on the 10th is already the 11th in UTC+2 and still the 10th in UTC-5.
    const late = [row("ent-booking", "z", { Reference: "Z" }, "2026-03-10T23:30:00.000Z")];
    const data = { records: late, instances: [], audit: [] };
    expect(localDay("2026-03-10T23:30:00.000Z", -120)).toBe("2026-03-11");
    expect(localDay("2026-03-10T23:30:00.000Z", 300)).toBe("2026-03-10");
    expect(run({ kind: "recordCount", entityId: "ent-booking" }, ctx({ data, tzOffsetMinutes: -120, range: { from: "2026-03-11", to: "2026-03-11" } }))).toMatchObject({ value: "1" });
    expect(run({ kind: "recordCount", entityId: "ent-booking" }, ctx({ data, tzOffsetMinutes: 300, range: { from: "2026-03-11", to: "2026-03-11" } }))).toMatchObject({ value: "0" });
  });

  it("distributes values, with blanks counted as blanks and the biggest group first", () => {
    const r = run({ kind: "statusDistribution", entityId: "ent-booking", fieldId: "fld-booking-status" });
    expect(r).toMatchObject({ kind: "bars", rows: [{ label: "Confirmed", value: 2 }, { label: "Declined", value: 1 }, { label: "Requested", value: 1 }] });
    const blank = run({ kind: "statusDistribution", entityId: "ent-booking", fieldId: "fld-booking-date" });
    expect(blank).toMatchObject({ kind: "bars", rows: expect.arrayContaining([{ label: "(blank)", value: 1, text: "1" }]) });
  });

  it("sums money without floating point error and averages to two places", () => {
    const sum = run({ kind: "groupedTotal", entityId: "ent-booking", fieldId: "fld-booking-quote", groupFieldId: "fld-booking-status", aggregate: "sum" });
    expect(sum).toMatchObject({ kind: "bars", rows: [{ label: "Declined", text: "1000.005" }, { label: "Requested", text: "12" }, { label: "Confirmed", text: "0.3" }] });
    const avg = run({ kind: "groupedTotal", entityId: "ent-booking", fieldId: "fld-booking-quote", groupFieldId: "fld-booking-venue", aggregate: "average" });
    expect(avg).toMatchObject({ rows: [{ label: "VEN-2", text: "506" }, { label: "VEN-1", text: "0.15" }] });
    expect(run({ kind: "groupedTotal", entityId: "ent-booking", groupFieldId: "fld-booking-status", aggregate: "count" })).toMatchObject({ rows: [{ label: "Confirmed", text: "2" }, { label: "Declined", text: "1" }, { label: "Requested", text: "1" }] });
  });

  it("draws a time series over real days, with zero days between, and sums a number per day", () => {
    const s = run({ kind: "timeSeries", entityId: "ent-booking" });
    expect(s).toMatchObject({ kind: "series" });
    if (s.kind !== "series") return;
    expect(s.points.map((p) => [p.label, p.text])).toEqual([["2026-03-10", "2"], ["2026-03-11", "0"], ["2026-03-12", "1"], ["2026-03-13", "0"], ["2026-03-14", "1"]]);
    const q = run({ kind: "timeSeries", entityId: "ent-booking", aggregate: "sum", fieldId: "fld-booking-quote" });
    if (q.kind !== "series") throw new Error("series");
    expect(q.points[0]).toMatchObject({ label: "2026-03-10", text: "0.3" });
    const byDate = run({ kind: "timeSeries", entityId: "ent-booking", dateFieldId: "fld-booking-date" });
    if (byDate.kind !== "series") throw new Error("series");
    expect(byDate.points.map((p) => p.label)).toEqual(["2026-03-09", "2026-03-10", "2026-03-11", "2026-03-12"].slice(0, 4));
  });

  it("alerts at or below a level, and lists due and overdue dates against today", () => {
    const low = run({ kind: "lowStock", entityId: "ent-venue", fieldId: "fld-venue-capacity", threshold: "40" });
    expect(low).toMatchObject({ kind: "list", rows: [["Old Barn", "5"], ["Campus Studio", "40"]] });
    expect(run({ kind: "lowStock", entityId: "ent-venue", fieldId: "fld-venue-capacity", threshold: "4" })).toMatchObject({ kind: "number", value: "0" });
    const due = run({ kind: "dueDates", entityId: "ent-venue", dateFieldId: "fld-venue-inspection", days: 14 });
    expect(due).toMatchObject({ kind: "list", rows: [["Harbour Hall", "2026-03-08", "Overdue by 2 days"], ["Campus Studio", "2026-03-20", "Due in 10 days"]] });
    expect(run({ kind: "dueDates", entityId: "ent-venue", dateFieldId: "fld-venue-inspection", days: 14 }, ctx({ today: "2026-03-20" }))).toMatchObject({ rows: [["Harbour Hall", "2026-03-08", "Overdue by 12 days"], ["Campus Studio", "2026-03-20", "Due today"]] });
  });

  it("measures workflows: pending by step, completion rate, and turnaround of finished requests only", () => {
    expect(run({ kind: "pending", entityId: "ent-booking", workflowId: "wf-booking" })).toMatchObject({ kind: "number", value: "2", hint: "Manager review: 2" });
    expect(run({ kind: "completion", entityId: "ent-booking", workflowId: "wf-booking" })).toMatchObject({ value: "50.0%", hint: "1 completed, 1 rejected, 2 still active" });
    // Finished: 4 h and 1.5 h, mean 2.75 h, shown to one decimal.
    expect(run({ kind: "turnaround", entityId: "ent-booking", workflowId: "wf-booking" })).toMatchObject({ value: "2.8 h", hint: expect.stringContaining("Mean over 2 finished requests") });
    expect(run({ kind: "turnaround", entityId: "ent-booking", workflowId: "wf-booking" }, ctx({ data: { records: bookings, instances: instances.filter((i) => i.status === "active"), audit: [] } }))).toMatchObject({ kind: "empty" });
  });

  it("times each state from completed intervals only", () => {
    const t = timeInState(instances, (s) => s);
    expect(t).toEqual([{ state: "st-manager", meanMs: 7200000, count: 1 }]);
  });

  it("says so when there is nothing to show, instead of inventing a figure", () => {
    const none = ctx({ data: { records: [], instances: [], audit: [] } });
    for (const kind of ["statusDistribution", "groupedTotal", "timeSeries", "recent"] as const) {
      const r = run({ kind, entityId: "ent-booking", fieldId: "fld-booking-status", groupFieldId: "fld-booking-status", aggregate: "count" }, none);
      expect(r.kind, kind).toBe("empty");
    }
    expect(run({ kind: "recordCount", entityId: "ent-booking" }, none)).toMatchObject({ kind: "number", value: "0" });
  });

  it("updates when a record changes", () => {
    const before = run({ kind: "recordCount", entityId: "ent-booking" });
    const after = run({ kind: "recordCount", entityId: "ent-booking" }, ctx({ data: { records: [...venues, ...bookings, row("ent-booking", "b9", { Reference: "B9" }, NOW)], instances, audit: [] } }));
    expect([before, after]).toMatchObject([{ value: "4" }, { value: "5" }]);
  });

  it("refuses settings that cannot be computed", () => {
    expect(widgetProblem(doc, w({ kind: "groupedTotal", entityId: "ent-booking", groupFieldId: "fld-booking-status", aggregate: "sum" }))).toBe("A sum or an average needs a numeric field.");
    expect(widgetProblem(doc, w({ kind: "pending", entityId: "ent-booking" }))).toBe("Choose the workflow to measure.");
    expect(widgetProblem(doc, w({ kind: "lowStock", entityId: "ent-venue", fieldId: "fld-venue-capacity", threshold: "lots" }))).toBe("Give the alert level as a number.");
    expect(widgetProblem(doc, w({ kind: "statusDistribution", entityId: "ent-venue", fieldId: "fld-venue-capacity" }))).toContain("grouped total");
    expect(widgetProblem(doc, w({ kind: "recordCount", entityId: "nope" }))).toBe("Choose an entity that exists.");
  });

  it("exports every result as the table it shows", () => {
    const r = run({ kind: "groupedTotal", entityId: "ent-booking", fieldId: "fld-booking-quote", groupFieldId: "fld-booking-status", aggregate: "sum" });
    expect(resultTable(r)).toEqual({ header: ["Group", "Value (Quote)"], rows: [["Declined", "1000.005"], ["Requested", "12"], ["Confirmed", "0.3"]] });
  });
});

describe("date ranges", () => {
  it("refuses an end before the start and a non-date, with the code of Requirement 21.7", () => {
    expect(validateRange({ from: "2026-03-10", to: "2026-03-09" })).toMatchObject({ code: "INVALID_DATE_RANGE", message: "the end date is earlier than the start date" });
    expect(validateRange({ from: "2026-02-30" })).toMatchObject({ code: "INVALID_DATE_RANGE", path: "range.from" });
    expect(validateRange({ from: "2026-03-10", to: "2026-03-10" })).toBeNull();
    expect(validateRange({})).toBeNull();
  });
  it("does day arithmetic on calendar days", () => {
    expect(addDays("2026-02-27", 3)).toBe("2026-03-02");
    expect(daysBetween("2026-03-10", "2026-03-08")).toBe(-2);
  });
});

/** A small RFC 4180 reader, to prove the writer's output reads back. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\r" && text[i + 1] === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      i++;
    } else cell += c;
  }
  return rows;
}

describe("CSV export", () => {
  it("reads back to the same cells, whatever they contain, except that formula-like cells are marked", () => {
    fc.assert(
      fc.property(fc.array(fc.array(fc.string({ maxLength: 12 }), { minLength: 3, maxLength: 3 }), { minLength: 1, maxLength: 6 }), (rows) => {
        const parsed = parseCsv(toCsv(["a", "b", "c"], rows));
        expect(parsed.length).toBe(rows.length + 1);
        parsed.slice(1).forEach((p, i) => p.forEach((cell, j) => expect(cell === rows[i]![j] || cell === `'${rows[i]![j]}`).toBe(true)));
      }),
    );
  });
  it("keeps a spreadsheet from running a formula, and leaves plain numbers alone", () => {
    for (const evil of ["=1+1", "+cmd|' /C calc'!A0", "-2+3", "@SUM(A1)", "\tx", "\rx"]) expect(csvCell(evil).replace(/^"/, "").startsWith("'"), evil).toBe(true);
    for (const ok of ["-5", "+7", "12.50", "-0.25", "plain", "a=b"]) expect(csvCell(ok), ok).toBe(ok);
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
  });
});
