import { allFindings } from "../guard/findings";
import { toCsv } from "../insights/csv";
import { computeReport, tableCsv } from "../insights/reports";
import { resultTable, type InsightsData } from "../insights/widgets";
import type { WeaveSpecDocument } from "../weavespec/schema";
import { validate } from "../weavespec/validate";

/**
 * Phase 08A: local scheduled checks and report exports. Pure: every function takes the moment and the browser's time
 * zone offset, so the same input always gives the same answer.
 *
 * A schedule has slots: the moments it should run (every hour on the hour, every day at a local time, or every week on
 * a weekday at a local time). A slot is due when it has passed and no run has covered it. Nothing runs while the
 * application is closed; when it opens again only the latest missed slot runs, once, and the run says how many earlier
 * slots it covered. This is not a server job: a hosted scheduler needs hosted mode.
 */

export const SCHEDULE_KINDS = ["check", "reportExport"] as const;
export type ScheduleKind = (typeof SCHEDULE_KINDS)[number];
export type Cadence = { every: "hour" } | { every: "day"; at: string } | { every: "week"; at: string; weekday: number };

export interface Schedule {
  id: string;
  name: string;
  kind: ScheduleKind;
  /** For a report export: the saved report layout to export. */
  reportLayoutId?: string;
  cadence: Cadence;
  enabled: boolean;
  createdAt: string;
}

export type RunStatus = "succeeded" | "attention" | "failed";
export interface ScheduleRun {
  id: string;
  scheduleId: string;
  /** The slot the run covers (ISO). A manual run covers the moment it was started. */
  slot: string;
  trigger: "due" | "manual";
  startedAt: string;
  finishedAt: string;
  status: RunStatus;
  summary: string;
  /** Earlier slots that were missed while the application was closed and are covered by this run. */
  missed: number;
  output?: { fileName: string; text: string };
}

export const MAX_SCHEDULES = 20;
export const MAX_RUNS_KEPT = 100;
/** Exports larger than this are not kept in the run history; the run says so. */
export const MAX_OUTPUT_CHARS = 200_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

const periodOf = (c: Cadence): number => (c.every === "hour" ? HOUR : c.every === "day" ? DAY : WEEK);
const minutesOf = (at: string): number => {
  const m = TIME.exec(at);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
};

/** What is wrong with a schedule, or null. */
export function scheduleProblem(s: Pick<Schedule, "name" | "kind" | "cadence" | "reportLayoutId">, doc: WeaveSpecDocument | null): string | null {
  const name = s.name.trim();
  if (name.length < 1 || name.length > 80) return "A schedule needs a name of 1 to 80 characters.";
  if (!SCHEDULE_KINDS.includes(s.kind)) return "Choose what the schedule does.";
  if (s.cadence.every !== "hour" && !TIME.test(s.cadence.at)) return "Give the time as HH:MM, for example 07:30.";
  if (s.cadence.every === "week" && !(Number.isInteger(s.cadence.weekday) && s.cadence.weekday >= 0 && s.cadence.weekday <= 6)) return "Choose a weekday.";
  if (s.kind === "reportExport") {
    if (!s.reportLayoutId) return "Choose the saved report to export.";
    if (doc && !(doc.reportLayouts ?? []).some((l) => l.id === s.reportLayoutId)) return "The saved report no longer exists.";
  }
  return null;
}

/** The latest slot at or before `now` (UTC ms), with local times taken at `tzOffsetMinutes` (as `Date.getTimezoneOffset`). */
export function slotAtOrBefore(c: Cadence, now: number, tzOffsetMinutes: number): number {
  const shift = tzOffsetMinutes * 60_000;
  const local = now - shift;
  let slot: number;
  if (c.every === "hour") slot = Math.floor(local / HOUR) * HOUR;
  else {
    const dayStart = Math.floor(local / DAY) * DAY;
    const at = minutesOf(c.at) * 60_000;
    if (c.every === "day") {
      slot = dayStart + at;
      if (slot > local) slot -= DAY;
    } else {
      const weekday = new Date(dayStart).getUTCDay();
      slot = dayStart - ((weekday - c.weekday + 7) % 7) * DAY + at;
      if (slot > local) slot -= WEEK;
    }
  }
  return slot + shift;
}

/** The first slot strictly after `t`. */
export function nextSlotAfter(c: Cadence, t: number, tzOffsetMinutes: number): number {
  return slotAtOrBefore(c, t, tzOffsetMinutes) + periodOf(c);
}

export interface DueRun {
  schedule: Schedule;
  /** ISO of the slot to run. */
  slot: string;
  missed: number;
}

/**
 * The schedules that should run now. A slot before the schedule existed never runs. With several missed slots only the
 * latest runs, and `missed` counts the others. Disabled schedules never run.
 */
export function dueRuns(schedules: readonly Schedule[], runs: readonly ScheduleRun[], now: number, tzOffsetMinutes: number): DueRun[] {
  const out: DueRun[] = [];
  for (const s of schedules) {
    if (!s.enabled) continue;
    const slot = slotAtOrBefore(s.cadence, now, tzOffsetMinutes);
    if (slot < Date.parse(s.createdAt)) continue;
    const last = runs.filter((r) => r.scheduleId === s.id && r.trigger === "due").reduce((m, r) => Math.max(m, Date.parse(r.slot)), Number.NEGATIVE_INFINITY);
    if (slot <= last) continue;
    const from = Number.isFinite(last) ? last : Math.max(Date.parse(s.createdAt), slot);
    const missed = Math.max(0, Math.round((slot - from) / periodOf(s.cadence)) - 1);
    out.push({ schedule: s, slot: new Date(slot).toISOString(), missed });
  }
  return out;
}

export interface TaskInput {
  doc: WeaveSpecDocument;
  data: InsightsData;
  today: string;
  tzOffsetMinutes: number;
}
export type TaskResult = Pick<ScheduleRun, "status" | "summary" | "output">;

const slug = (s: string) => s.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "report";

/** Runs one schedule's task. Never throws: a failure is a failed run with the reason. */
export function runTask(s: Schedule, input: TaskInput): TaskResult {
  try {
    if (s.kind === "check") {
      const result = validate(input.doc);
      const errors = result.issues.filter((i) => i.severity === "error");
      const findings = allFindings(input.doc).map((f) => f.issue);
      const blocking = findings.filter((i) => i.severity === "error");
      const warnings = result.issues.filter((i) => i.severity === "warning").length + findings.filter((i) => i.severity === "warning").length;
      const codes = [...new Set([...errors, ...blocking].map((i) => i.code))].slice(0, 5);
      const status: RunStatus = errors.length + blocking.length > 0 ? "attention" : "succeeded";
      const summary = status === "succeeded" ? `The draft is valid. ${warnings} warning${warnings === 1 ? "" : "s"}.` : `${errors.length + blocking.length} problem${errors.length + blocking.length === 1 ? "" : "s"} block publishing (${codes.join(", ")}). ${warnings} warning${warnings === 1 ? "" : "s"}.`;
      return { status, summary };
    }
    const layout = (input.doc.reportLayouts ?? []).find((l) => l.id === s.reportLayoutId);
    if (!layout) return { status: "failed", summary: "The saved report no longer exists, so nothing was exported." };
    const sections = computeReport(layout, { doc: input.doc, data: input.data, range: {}, tzOffsetMinutes: input.tzOffsetMinutes, today: input.today });
    const parts: string[] = [];
    let problems = 0;
    for (const r of sections) {
      if (r.kind === "metric") {
        const t = resultTable(r.result);
        parts.push(toCsv(["Section"], [[r.result.title]]), toCsv(t.header, t.rows));
      } else if (r.kind === "table") {
        const t = tableCsv(r);
        parts.push(toCsv(["Section"], [[r.title]]), toCsv(t.header, t.rows));
      } else if (r.kind === "problem") problems++;
    }
    const text = parts.join("\r\n");
    const fileName = `${slug(layout.name)}-${input.today}.csv`;
    const tooLarge = text.length > MAX_OUTPUT_CHARS;
    const summary = `Exported ${layout.name}: ${sections.length - problems} section${sections.length - problems === 1 ? "" : "s"}${problems > 0 ? `, ${problems} could not be computed` : ""}.${tooLarge ? " The file is larger than 200,000 characters and was not kept; export it from the report instead." : ""}`;
    return { status: problems > 0 ? "attention" : "succeeded", summary, ...(tooLarge ? {} : { output: { fileName, text } }) };
  } catch (e) {
    return { status: "failed", summary: `The run failed: ${e instanceof Error ? e.message.slice(0, 200) : "unknown error"}.` };
  }
}

/** A short description of when a schedule runs. */
export function cadenceLabel(c: Cadence): string {
  if (c.every === "hour") return "Every hour, on the hour";
  if (c.every === "day") return `Every day at ${c.at}`;
  return `Every ${WEEKDAYS[c.weekday] ?? "week"} at ${c.at}`;
}
