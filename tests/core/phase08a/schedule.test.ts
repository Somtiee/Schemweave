import { describe, expect, it } from "vitest";
import { fc } from "../../support/fc-config";
import { dueRuns, nextSlotAfter, runTask, scheduleProblem, slotAtOrBefore, type Cadence, type Schedule, type ScheduleRun, type TaskInput } from "../../../src/core/schedule/schedule";
import { generateApp } from "../../../src/core/app/studio";
import { starterLayouts } from "../../../src/core/insights/reports";
import type { WeaveSpecDocument } from "../../../src/core/weavespec/schema";
import { venueDoc, row } from "../phase06/support";

const at = (iso: string) => Date.parse(iso);
const schedule = (cadence: Cadence, createdAt = "2026-03-01T00:00:00.000Z", extra: Partial<Schedule> = {}): Schedule => ({ id: "s1", name: "Morning check", kind: "check", cadence, enabled: true, createdAt, ...extra });
const run = (slot: string, trigger: ScheduleRun["trigger"] = "due"): ScheduleRun => ({ id: `r-${slot}`, scheduleId: "s1", slot, trigger, startedAt: slot, finishedAt: slot, status: "succeeded", summary: "", missed: 0 });

describe("slots in local time", () => {
  it("a daily slot is at the local time: UTC+2 at 08:00 is 06:00 UTC, and before it the slot is yesterday's", () => {
    const daily: Cadence = { every: "day", at: "08:00" };
    // getTimezoneOffset is -120 for UTC+2.
    expect(new Date(slotAtOrBefore(daily, at("2026-03-10T06:30:00.000Z"), -120)).toISOString()).toBe("2026-03-10T06:00:00.000Z");
    expect(new Date(slotAtOrBefore(daily, at("2026-03-10T05:59:00.000Z"), -120)).toISOString()).toBe("2026-03-09T06:00:00.000Z");
    expect(new Date(nextSlotAfter(daily, at("2026-03-10T06:30:00.000Z"), -120)).toISOString()).toBe("2026-03-11T06:00:00.000Z");
  });

  it("a weekly slot falls on its weekday: Monday 09:30 in UTC-5", () => {
    const weekly: Cadence = { every: "week", at: "09:30", weekday: 1 };
    // Wednesday 2026-03-11, 12:00 UTC. The last Monday 09:30 local (UTC-5) is 2026-03-09 14:30 UTC.
    expect(new Date(slotAtOrBefore(weekly, at("2026-03-11T12:00:00.000Z"), 300)).toISOString()).toBe("2026-03-09T14:30:00.000Z");
    expect(new Date(slotAtOrBefore(weekly, at("2026-03-09T14:30:00.000Z"), 300)).toISOString()).toBe("2026-03-09T14:30:00.000Z");
  });

  it("property: the slot is never after now, the next one is after now, and they are one period apart", () => {
    const cadence = fc.oneof(
      fc.constant<Cadence>({ every: "hour" }),
      fc.record({ h: fc.integer({ min: 0, max: 23 }), m: fc.integer({ min: 0, max: 59 }) }).map(({ h, m }): Cadence => ({ every: "day", at: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}` })),
      fc.record({ h: fc.integer({ min: 0, max: 23 }), d: fc.integer({ min: 0, max: 6 }) }).map(({ h, d }): Cadence => ({ every: "week", at: `${String(h).padStart(2, "0")}:15`, weekday: d })),
    );
    fc.assert(
      fc.property(cadence, fc.integer({ min: at("2025-01-01T00:00:00Z"), max: at("2028-01-01T00:00:00Z") }), fc.integer({ min: -840, max: 720 }), (c, now, tz) => {
        const slot = slotAtOrBefore(c, now, tz);
        const next = nextSlotAfter(c, now, tz);
        expect(slot).toBeLessThanOrEqual(now);
        expect(next).toBeGreaterThan(now);
        expect(next - slot).toBe(c.every === "hour" ? 3_600_000 : c.every === "day" ? 86_400_000 : 604_800_000);
      }),
    );
  });
});

describe("what is due", () => {
  const daily: Cadence = { every: "day", at: "08:00" };

  it("runs a passed slot once; after its run it is not due until the next slot", () => {
    const now = at("2026-03-10T09:00:00.000Z");
    expect(dueRuns([schedule(daily)], [], now, 0)).toMatchObject([{ slot: "2026-03-10T08:00:00.000Z" }]);
    expect(dueRuns([schedule(daily)], [run("2026-03-10T08:00:00.000Z")], now, 0)).toEqual([]);
    expect(dueRuns([schedule(daily)], [run("2026-03-10T08:00:00.000Z")], at("2026-03-11T08:00:00.000Z"), 0)).toMatchObject([{ slot: "2026-03-11T08:00:00.000Z", missed: 0 }]);
  });

  it("after the application was closed for three days, only the latest slot runs and it counts the two it covers", () => {
    const due = dueRuns([schedule(daily)], [run("2026-03-10T08:00:00.000Z")], at("2026-03-13T10:00:00.000Z"), 0);
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ slot: "2026-03-13T08:00:00.000Z", missed: 2 });
  });

  it("never runs a slot from before the schedule existed, a disabled schedule, or on a manual run's account", () => {
    expect(dueRuns([schedule(daily, "2026-03-10T08:30:00.000Z")], [], at("2026-03-10T09:00:00.000Z"), 0)).toEqual([]);
    expect(dueRuns([schedule(daily, undefined, { enabled: false })], [], at("2026-03-10T09:00:00.000Z"), 0)).toEqual([]);
    expect(dueRuns([schedule(daily)], [run("2026-03-10T08:30:00.000Z", "manual")], at("2026-03-10T09:00:00.000Z"), 0)).toHaveLength(1);
  });
});

describe("tasks", () => {
  const doc: WeaveSpecDocument = (() => {
    const g = generateApp(venueDoc());
    if (!g.ok) throw new Error("gen");
    return { ...g.doc, reportLayouts: starterLayouts(g.doc) };
  })();
  const input = (d = doc): TaskInput => ({
    doc: d,
    data: { records: [row("ent-venue", "v1", { Code: "VEN-1", Name: "Hall", Area: "Harbour", Capacity: "200", "Hourly rate": "85.5", "Next inspection": null }, "2026-03-01T10:00:00.000Z")], instances: [], audit: [] },
    today: "2026-03-10",
    tzOffsetMinutes: 0,
  });

  it("a check reports a valid draft as succeeded and an invalid one as needing attention with the codes", () => {
    expect(runTask(schedule({ every: "hour" }), input())).toMatchObject({ status: "succeeded", summary: expect.stringMatching(/^The draft is valid/) });
    const broken = structuredClone(doc);
    broken.entities[0]!.fields.push({ ...broken.entities[0]!.fields[0]!, name: "Copy" });
    const r = runTask(schedule({ every: "hour" }), input(broken));
    expect(r.status).toBe("attention");
    expect(r.summary).toContain("DUPLICATE_ID");
  });

  it("a report export produces the CSV of the saved report from the real records; a missing report fails", () => {
    const layout = doc.reportLayouts![0]!;
    const r = runTask(schedule({ every: "hour" }, undefined, { kind: "reportExport", reportLayoutId: layout.id }), input());
    expect(r.status).toBe("succeeded");
    expect(r.output?.fileName).toMatch(/-2026-03-10\.csv$/);
    expect(r.output?.text).toContain("Section");
    expect(runTask(schedule({ every: "hour" }, undefined, { kind: "reportExport", reportLayoutId: "gone" }), input())).toMatchObject({ status: "failed" });
  });

  it("refuses an unusable schedule with a reason", () => {
    expect(scheduleProblem({ name: " ", kind: "check", cadence: { every: "hour" } }, doc)).toMatch(/name/);
    expect(scheduleProblem({ name: "x", kind: "check", cadence: { every: "day", at: "25:00" } }, doc)).toMatch(/HH:MM/);
    expect(scheduleProblem({ name: "x", kind: "check", cadence: { every: "week", at: "07:00", weekday: 9 } }, doc)).toMatch(/weekday/);
    expect(scheduleProblem({ name: "x", kind: "reportExport", cadence: { every: "hour" }, reportLayoutId: "gone" }, doc)).toMatch(/no longer exists/);
    expect(scheduleProblem({ name: "x", kind: "reportExport", cadence: { every: "hour" }, reportLayoutId: doc.reportLayouts![0]!.id }, doc)).toBeNull();
  });
});
