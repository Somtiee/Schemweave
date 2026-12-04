import { displayName, valueToText, type RecordRow } from "../app/records";
import { isNumeric, labelField } from "../app/resolve";
import * as D from "../numeric/decimal";
import type { DashboardWidget, Entity, Field, WeaveSpecDocument, Workflow } from "../weavespec/schema";
import { addDays, daysBetween, inRange, localDay, type DateRange } from "./range";

/**
 * WeaveInsights: metrics computed from the records, workflow instances and audit events that exist, and from nothing
 * else. A metric with nothing to show says so; it never shows a placeholder number. Money and quantities are summed
 * with exact decimals. Only the chart geometry uses JavaScript numbers; the exact text is always carried beside it.
 *
 * Which properties each kind reads:
 *   recordCount          entity
 *   statusDistribution   fieldId (any non-numeric field), or workflowId alone for the state of each instance
 *   pending              workflowId
 *   turnaround           workflowId
 *   completion           workflowId
 *   groupedTotal         groupFieldId, aggregate (count, sum or average) and, for sum or average, a numeric fieldId
 *   timeSeries           dateFieldId (a date field; default: the day each record was created), aggregate (count or sum with fieldId)
 *   lowStock             fieldId (numeric) and threshold
 *   dueDates             dateFieldId (a date field) and days
 *   recent               entity
 *   chart                the Foundation kind: the distribution of the entity's first enumeration, else a count
 */

export interface InstanceLite {
  id: string;
  workflowId: string;
  recordId: string;
  state: string;
  status: "active" | "completed" | "rejected" | "ended";
  createdAt: string;
  updatedAt: string;
  history: Array<{ at: string; from: string; to: string; automatic: boolean; event: string }>;
}

export interface InsightsData {
  records: readonly RecordRow[];
  instances: readonly InstanceLite[];
  audit: ReadonlyArray<{ timestamp: string; actionCode: string; subjectId: string }>;
}

export interface InsightsContext {
  doc: WeaveSpecDocument;
  data: InsightsData;
  range: DateRange;
  /** `Date.getTimezoneOffset()` of the browser: days are local calendar days. */
  tzOffsetMinutes: number;
  /** Today as a local calendar day. */
  today: string;
}

export interface Bar {
  label: string;
  value: number;
  text: string;
}
export type WidgetResult =
  | { kind: "number"; id: string; title: string; value: string; hint?: string }
  | { kind: "bars"; id: string; title: string; rows: Bar[]; unit?: string }
  | { kind: "series"; id: string; title: string; points: Bar[]; unit?: string }
  | { kind: "list"; id: string; title: string; columns: string[]; rows: string[][]; recordIds: string[] }
  | { kind: "empty"; id: string; title: string; reason: string };

const entityOf = (doc: WeaveSpecDocument, id: string): Entity | undefined => doc.entities.find((e) => e.id === id);
const fieldOf = (e: Entity | undefined, id: string | undefined): Field | undefined => (id ? e?.fields.find((f) => f.id === id) : undefined);
const workflowOf = (doc: WeaveSpecDocument, id: string | undefined): Workflow | undefined => doc.workflows.find((w) => w.id === id);

/** What is wrong with a metric's settings, or null. Used by the studio so an unusable metric is never saved. */
export function widgetProblem(doc: WeaveSpecDocument, w: DashboardWidget): string | null {
  const e = entityOf(doc, w.entityId);
  if (!e) return "Choose an entity that exists.";
  const f = fieldOf(e, w.fieldId);
  const g = fieldOf(e, w.groupFieldId);
  const d = fieldOf(e, w.dateFieldId);
  if (w.fieldId && !f) return "The chosen field no longer exists.";
  if (w.groupFieldId && !g) return "The chosen grouping field no longer exists.";
  if (w.dateFieldId && !d) return "The chosen date field no longer exists.";
  switch (w.kind) {
    case "recordCount":
    case "recent":
    case "chart":
      return null;
    case "statusDistribution":
      if (!f && !w.workflowId) return "Choose the field whose values are counted.";
      if (f && isNumeric(f.fieldType)) return "Count the values of a text, choice, yes/no or reference field. Use a grouped total for numbers.";
      return w.workflowId && !workflowOf(doc, w.workflowId) ? "The workflow no longer exists." : null;
    case "pending":
    case "turnaround":
    case "completion":
      return workflowOf(doc, w.workflowId) ? null : "Choose the workflow to measure.";
    case "groupedTotal":
      if (!g) return "Choose the field to group by.";
      if ((w.aggregate ?? "sum") !== "count" && !(f && isNumeric(f.fieldType))) return "A sum or an average needs a numeric field.";
      return null;
    case "timeSeries":
      if (d && d.fieldType !== "date" && d.fieldType !== "datetime") return "The date field must be a date.";
      if (w.aggregate === "sum" && !(f && isNumeric(f.fieldType))) return "A sum needs a numeric field.";
      return null;
    case "lowStock":
      if (!(f && isNumeric(f.fieldType))) return "Choose the numeric field to watch.";
      return w.threshold !== undefined && D.parseDecimal(w.threshold.trim()) ? null : "Give the alert level as a number.";
    case "dueDates":
      return d && (d.fieldType === "date" || d.fieldType === "datetime") ? null : "Choose the date field that holds the due date.";
  }
}

function recordsOf(ctx: InsightsContext, entityId: string): RecordRow[] {
  return ctx.data.records.filter((r) => r.entityId === entityId && inRange(localDay(r.createdAt, ctx.tzOffsetMinutes), ctx.range));
}

const dec = (text: string): D.Decimal | null => D.parseDecimal(text.trim().replace(/^[$€£¥]\s?/, "").replace(/,/g, "").replace(/^\+/, ""));
const num = (d: D.Decimal): number => Number(D.toString(d));

/** Two decimal places, half away from zero, for averages. */
function rounded(d: D.Decimal): string {
  const hundred = D.parseDecimal("100") as D.Decimal;
  return D.toString(D.div(D.round(D.mul(d, hundred)), hundred));
}

export function title(w: DashboardWidget, fallback: string): string {
  return w.title ?? fallback;
}

function empty(w: DashboardWidget, t: string, reason: string): WidgetResult {
  return { kind: "empty", id: w.id, title: t, reason };
}

/** Instances of a workflow whose creation day is in the range. */
function instancesOf(ctx: InsightsContext, workflowId: string): InstanceLite[] {
  return ctx.data.instances.filter((i) => i.workflowId === workflowId && inRange(localDay(i.createdAt, ctx.tzOffsetMinutes), ctx.range));
}

const finished = (i: InstanceLite): boolean => i.status !== "active";

/** Hours between two timestamps as text with one decimal. */
export const hours = (ms: number): string => (Math.round(ms / 360000) / 10).toFixed(1);

/** Mean time spent in each state, from completed intervals only (Requirement 21.6): entered at one entry, left at the next. */
export function timeInState(instances: readonly InstanceLite[], labelOf: (stateId: string) => string): Array<{ state: string; meanMs: number; count: number }> {
  const sums = new Map<string, { total: number; count: number }>();
  for (const inst of instances) {
    inst.history.forEach((h, i) => {
      const next = inst.history[i + 1];
      if (!next || next.from !== h.to) return;
      const ms = Date.parse(next.at) - Date.parse(h.at);
      if (Number.isNaN(ms) || ms < 0) return;
      const s = sums.get(h.to) ?? { total: 0, count: 0 };
      sums.set(h.to, { total: s.total + ms, count: s.count + 1 });
    });
  }
  return [...sums.entries()].map(([state, s]) => ({ state: labelOf(state), meanMs: s.total / s.count, count: s.count })).sort((a, b) => b.meanMs - a.meanMs || a.state.localeCompare(b.state));
}

export function computeWidget(w: DashboardWidget, ctx: InsightsContext): WidgetResult {
  const e = entityOf(ctx.doc, w.entityId);
  const problem = widgetProblem(ctx.doc, w);
  if (!e) return empty(w, w.title ?? "Metric", "The entity of this metric no longer exists.");
  const wf = workflowOf(ctx.doc, w.workflowId);
  if (problem) return empty(w, w.title ?? e.name, problem);
  const f = fieldOf(e, w.fieldId);
  const g = fieldOf(e, w.groupFieldId);
  const d = fieldOf(e, w.dateFieldId);
  const rows = recordsOf(ctx, e.id);
  const label = (s: string) => wf?.states.find((x) => x.id === s)?.label ?? s;

  switch (w.kind) {
    case "recordCount":
      return { kind: "number", id: w.id, title: title(w, `${e.name} records`), value: String(rows.length), hint: rows.length === 0 ? "No records yet" : undefined } as WidgetResult;

    case "chart":
    case "statusDistribution": {
      const field = f ?? (w.kind === "chart" ? e.fields.find((x) => x.fieldType === "enum") : undefined);
      const t = title(w, field ? `${e.name} by ${field.name}` : w.workflowId ? `${wf?.name ?? "Workflow"} by state` : `${e.name} records`);
      if (field) {
        if (rows.length === 0) return empty(w, t, "No records in this range.");
        const counts = new Map<string, number>();
        for (const r of rows) {
          const v = valueToText(r.fields[field.name]) || "(blank)";
          counts.set(v, (counts.get(v) ?? 0) + 1);
        }
        const bars = [...counts.entries()].map(([label2, n]) => ({ label: label2, value: n, text: String(n) })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
        return { kind: "bars", id: w.id, title: t, rows: bars, unit: "records" };
      }
      if (wf) {
        const list = instancesOf(ctx, wf.id);
        if (list.length === 0) return empty(w, t, "No workflow instances in this range.");
        const counts = new Map<string, number>();
        for (const i of list) counts.set(label(i.state), (counts.get(label(i.state)) ?? 0) + 1);
        return { kind: "bars", id: w.id, title: t, rows: [...counts.entries()].map(([k, n]) => ({ label: k, value: n, text: String(n) })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label)), unit: "requests" };
      }
      return { kind: "number", id: w.id, title: t, value: String(rows.length) };
    }

    case "pending": {
      const t = title(w, `Pending ${wf?.name ?? "requests"}`);
      const list = instancesOf(ctx, (wf as Workflow).id).filter((i) => i.status === "active");
      if (list.length === 0) return { kind: "number", id: w.id, title: t, value: "0", hint: "Nothing is waiting" };
      const by = new Map<string, number>();
      for (const i of list) by.set(label(i.state), (by.get(label(i.state)) ?? 0) + 1);
      return { kind: "number", id: w.id, title: t, value: String(list.length), hint: [...by.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) => `${k}: ${n}`).join(", ") };
    }

    case "completion": {
      const t = title(w, `${(wf as Workflow).name} completion`);
      const list = instancesOf(ctx, (wf as Workflow).id);
      const done = list.filter(finished);
      if (done.length === 0) return empty(w, t, list.length === 0 ? "No requests in this range." : "No request has finished yet.");
      const completed = done.filter((i) => i.status === "completed").length;
      const rejected = done.filter((i) => i.status === "rejected").length;
      return { kind: "number", id: w.id, title: t, value: `${(Math.round((completed / done.length) * 1000) / 10).toFixed(1)}%`, hint: `${completed} completed, ${rejected} rejected, ${list.length - done.length} still active` };
    }

    case "turnaround": {
      const t = title(w, `${(wf as Workflow).name} turnaround`);
      const done = instancesOf(ctx, (wf as Workflow).id).filter(finished);
      const spans = done.map((i) => Date.parse(i.updatedAt) - Date.parse(i.createdAt)).filter((ms) => !Number.isNaN(ms) && ms >= 0);
      if (spans.length === 0) return empty(w, t, "No request has finished yet.");
      const mean = spans.reduce((a, b) => a + b, 0) / spans.length;
      const slow = timeInState(done, label)[0];
      return { kind: "number", id: w.id, title: t, value: `${hours(mean)} h`, hint: `Mean over ${spans.length} finished request${spans.length === 1 ? "" : "s"}${slow ? `. Slowest step: ${slow.state}, ${hours(slow.meanMs)} h` : ""}` };
    }

    case "groupedTotal": {
      const field = g as Field;
      const agg = w.aggregate ?? "sum";
      const t = title(w, agg === "count" ? `${e.name} by ${field.name}` : `${agg === "sum" ? "Total" : "Average"} ${f?.name ?? ""} by ${field.name}`);
      if (rows.length === 0) return empty(w, t, "No records in this range.");
      const groups = new Map<string, { sum: D.Decimal; n: number }>();
      for (const r of rows) {
        const key = valueToText(r.fields[field.name]) || "(blank)";
        const cur = groups.get(key) ?? { sum: D.parseDecimal("0") as D.Decimal, n: 0 };
        if (agg === "count") groups.set(key, { sum: cur.sum, n: cur.n + 1 });
        else {
          const v = dec(valueToText(r.fields[(f as Field).name]));
          if (v) groups.set(key, { sum: D.add(cur.sum, v), n: cur.n + 1 });
        }
      }
      if (groups.size === 0) return empty(w, t, `No record has a value for ${f?.name ?? "this field"}.`);
      const bars = [...groups.entries()].map(([k, s]) => {
        const value = agg === "count" ? D.parseDecimal(String(s.n)) as D.Decimal : agg === "sum" ? s.sum : D.div(s.sum, D.parseDecimal(String(s.n)) as D.Decimal);
        const text = agg === "average" ? rounded(value) : D.toString(value);
        return { label: k, value: num(value), text };
      });
      return { kind: "bars", id: w.id, title: t, rows: bars.sort((a, b) => b.value - a.value || a.label.localeCompare(b.label)), unit: agg === "count" ? "records" : f?.name ?? "" };
    }

    case "timeSeries": {
      const agg = w.aggregate ?? "count";
      const t = title(w, agg === "sum" ? `${f?.name ?? "Total"} per day` : `${e.name} per day`);
      const per = new Map<string, D.Decimal>();
      for (const r of rows) {
        const day = d ? valueToText(r.fields[d.name]).slice(0, 10) : localDay(r.createdAt, ctx.tzOffsetMinutes);
        if (day === "" || !inRange(day, ctx.range)) continue;
        const add = agg === "sum" ? dec(valueToText(r.fields[(f as Field).name])) : (D.parseDecimal("1") as D.Decimal);
        if (!add) continue;
        per.set(day, D.add(per.get(day) ?? (D.parseDecimal("0") as D.Decimal), add));
      }
      if (per.size === 0) return empty(w, t, "No records with a date in this range.");
      const days = [...per.keys()].sort();
      const first = days[0] as string;
      const last = days[days.length - 1] as string;
      const span = daysBetween(first, last);
      const points: Bar[] = [];
      if (span <= 120) {
        for (let i = 0; i <= span; i++) {
          const day = addDays(first, i);
          const v = per.get(day) ?? (D.parseDecimal("0") as D.Decimal);
          points.push({ label: day, value: num(v), text: D.toString(v) });
        }
      } else {
        const months = new Map<string, D.Decimal>();
        for (const [day, v] of per) months.set(day.slice(0, 7), D.add(months.get(day.slice(0, 7)) ?? (D.parseDecimal("0") as D.Decimal), v));
        for (const k of [...months.keys()].sort()) points.push({ label: k, value: num(months.get(k) as D.Decimal), text: D.toString(months.get(k) as D.Decimal) });
      }
      return { kind: "series", id: w.id, title: t, points, unit: agg === "sum" ? f?.name ?? "" : "records" };
    }

    case "lowStock": {
      const field = f as Field;
      const level = D.parseDecimal((w.threshold ?? "").trim()) as D.Decimal;
      const t = title(w, `${e.name}: ${field.name} at or below ${D.toString(level)}`);
      const low = rows
        .map((r) => ({ r, v: dec(valueToText(r.fields[field.name])) }))
        .filter((x): x is { r: RecordRow; v: D.Decimal } => x.v !== null && D.cmp(x.v, level) <= 0)
        .sort((a, b) => D.cmp(a.v, b.v) || displayName(e, a.r).localeCompare(displayName(e, b.r)));
      if (low.length === 0) return { kind: "number", id: w.id, title: t, value: "0", hint: "No record is at or below the alert level" };
      return { kind: "list", id: w.id, title: t, columns: [labelField(e)?.name ?? "Record", field.name], rows: low.map((x) => [displayName(e, x.r), D.toString(x.v)]), recordIds: low.map((x) => x.r.id) };
    }

    case "dueDates": {
      const field = d as Field;
      const days = w.days ?? 30;
      const t = title(w, `${e.name}: ${field.name} due within ${days} days`);
      const limit = addDays(ctx.today, days);
      const due = rows
        .map((r) => ({ r, day: valueToText(r.fields[field.name]).slice(0, 10) }))
        .filter((x) => x.day !== "" && x.day <= limit)
        .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : displayName(e, a.r).localeCompare(displayName(e, b.r))));
      if (due.length === 0) return { kind: "number", id: w.id, title: t, value: "0", hint: "Nothing is overdue or due soon" };
      const when = (day: string) => {
        const n = daysBetween(ctx.today, day);
        return n < 0 ? `Overdue by ${-n} day${n === -1 ? "" : "s"}` : n === 0 ? "Due today" : `Due in ${n} day${n === 1 ? "" : "s"}`;
      };
      return { kind: "list", id: w.id, title: t, columns: [labelField(e)?.name ?? "Record", field.name, "Status"], rows: due.map((x) => [displayName(e, x.r), x.day, when(x.day)]), recordIds: due.map((x) => x.r.id) };
    }

    case "recent": {
      const t = title(w, `Latest ${e.name} records`);
      if (rows.length === 0) return empty(w, t, "No records in this range.");
      const latest = [...rows].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? 1 : -1)).slice(0, 5);
      return { kind: "list", id: w.id, title: t, columns: [labelField(e)?.name ?? "Record", "Created"], rows: latest.map((r) => [displayName(e, r), localDay(r.createdAt, ctx.tzOffsetMinutes)]), recordIds: latest.map((r) => r.id) };
    }
  }
}

/** The text of a result as CSV rows, so every metric can be exported exactly as shown. */
export function resultTable(r: WidgetResult): { header: string[]; rows: string[][] } {
  switch (r.kind) {
    case "number":
      return { header: ["Metric", "Value", "Note"], rows: [[r.title, r.value, r.hint ?? ""]] };
    case "bars":
    case "series":
      return { header: [r.kind === "bars" ? "Group" : "Day", r.unit ? `Value (${r.unit})` : "Value"], rows: (r.kind === "bars" ? r.rows : r.points).map((p) => [p.label, p.text]) };
    case "list":
      return { header: r.columns, rows: r.rows };
    case "empty":
      return { header: ["Metric", "Note"], rows: [[r.title, r.reason]] };
  }
}

/** The widgets of a dashboard in order, computed. */
export function computeDashboard(widgets: readonly DashboardWidget[], ctx: InsightsContext): WidgetResult[] {
  return widgets.map((w) => computeWidget(w, ctx));
}
