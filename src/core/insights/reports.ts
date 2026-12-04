import { valueToText } from "../app/records";
import { stableId } from "../schema/ids";
import type { DashboardWidget, Entity, ReportLayout, ReportSection, WeaveSpecDocument } from "../weavespec/schema";
import { ReportLayoutSchema } from "../weavespec/schema";
import { addDays, inRange, localDay, type DateRange } from "./range";
import { computeWidget, widgetProblem, type InsightsContext, type WidgetResult } from "./widgets";

/**
 * Saved report layouts. Pure: a layout and the project's real records give the same report every time. Nothing is
 * sampled or estimated; a section that cannot be computed says why.
 */

export const MAX_REPORTS = 50;
export const MAX_SECTIONS = 30;
export const MAX_TABLE_ROWS = 1000;

export type TableSection = Extract<ReportSection, { kind: "table" }>;
export interface TableResult {
  kind: "table";
  id: string;
  title: string;
  header: string[];
  groups: Array<{ label: string | null; rows: string[][]; recordIds: string[] }>;
  total: number;
  shown: number;
}
export type SectionResult = { kind: "metric"; id: string; result: WidgetResult } | TableResult | { kind: "text"; id: string; text: string } | { kind: "problem"; id: string; message: string };

const entityOf = (doc: WeaveSpecDocument, id: string): Entity | undefined => doc.entities.find((e) => e.id === id);

/** The date range a layout asks for, as local days. "Last N days" is counted back from today. */
export function layoutRange(layout: ReportLayout, today: string): DateRange {
  const r = layout.range;
  if (!r) return {};
  if (r.days) return { from: addDays(today, -(r.days - 1)), to: today };
  return { ...(r.from ? { from: r.from } : {}), ...(r.to ? { to: r.to } : {}) };
}

function matches(op: NonNullable<TableSection["filters"]>[number]["op"], value: string, wanted: string | undefined): boolean {
  const w = (wanted ?? "").trim();
  const num = (s: string) => (s.trim() === "" || Number.isNaN(Number(s)) ? null : Number(s));
  switch (op) {
    case "eq":
      return value.toLowerCase() === w.toLowerCase();
    case "neq":
      return value.toLowerCase() !== w.toLowerCase();
    case "contains":
      return value.toLowerCase().includes(w.toLowerCase());
    case "gte":
    case "lte": {
      const a = num(value);
      const b = num(w);
      // Numbers compare as numbers, ISO dates and other text in text order.
      if (a !== null && b !== null) return op === "gte" ? a >= b : a <= b;
      return op === "gte" ? value >= w : value <= w;
    }
    case "empty":
      return value === "";
    case "notEmpty":
      return value !== "";
  }
}

export function tableProblem(doc: WeaveSpecDocument, s: TableSection): string | null {
  const e = entityOf(doc, s.entityId);
  if (!e) return "The entity of this table is no longer in the model.";
  const has = (id: string) => e.fields.some((f) => f.id === id);
  if (s.columns.length === 0 || !s.columns.every(has)) return "A column of this table is no longer a field of the entity.";
  if ((s.filters ?? []).some((f) => !has(f.fieldId))) return "A filter names a field that is no longer in the entity.";
  if (s.groupBy && !has(s.groupBy)) return "The grouping field is no longer in the entity.";
  if (s.sort && !has(s.sort.fieldId)) return "The sort field is no longer in the entity.";
  return null;
}

function computeTable(s: TableSection, ctx: InsightsContext): SectionResult {
  const problem = tableProblem(ctx.doc, s);
  if (problem) return { kind: "problem", id: s.id, message: problem };
  const e = entityOf(ctx.doc, s.entityId) as Entity;
  const field = (id: string) => e.fields.find((f) => f.id === id);
  let rows = ctx.data.records.filter((r) => r.entityId === e.id);
  if (ctx.range.from || ctx.range.to) rows = rows.filter((r) => inRange(localDay(r.createdAt, ctx.tzOffsetMinutes), ctx.range));
  for (const f of s.filters ?? []) {
    const name = field(f.fieldId)?.name ?? "";
    rows = rows.filter((r) => matches(f.op, valueToText(r.fields[name]), f.value));
  }
  if (s.sort) {
    const name = field(s.sort.fieldId)?.name ?? "";
    const dir = s.sort.direction === "asc" ? 1 : -1;
    const numeric = ["integer", "decimal", "currency"].includes(field(s.sort.fieldId)?.fieldType ?? "");
    rows = [...rows].sort((a, b) => {
      const x = valueToText(a.fields[name]);
      const y = valueToText(b.fields[name]);
      const c = numeric && x !== "" && y !== "" ? Number(x) - Number(y) : x.localeCompare(y);
      return c * dir || a.id.localeCompare(b.id);
    });
  } else rows = [...rows].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const total = rows.length;
  const limit = Math.min(s.limit ?? MAX_TABLE_ROWS, MAX_TABLE_ROWS);
  const shownRows = rows.slice(0, limit);
  const cols = s.columns.map((id) => field(id)?.name ?? id);
  const toRow = (r: (typeof rows)[number]) => cols.map((c) => valueToText(r.fields[c]));
  const groups: TableResult["groups"] = [];
  if (s.groupBy) {
    const name = field(s.groupBy)?.name ?? "";
    const byKey = new Map<string, typeof rows>();
    for (const r of shownRows) {
      const k = valueToText(r.fields[name]);
      byKey.set(k, [...(byKey.get(k) ?? []), r]);
    }
    for (const k of [...byKey.keys()].sort((a, b) => a.localeCompare(b))) {
      const list = byKey.get(k) ?? [];
      groups.push({ label: k === "" ? "(empty)" : k, rows: list.map(toRow), recordIds: list.map((r) => r.id) });
    }
  } else groups.push({ label: null, rows: shownRows.map(toRow), recordIds: shownRows.map((r) => r.id) });
  return { kind: "table", id: s.id, title: s.title ?? `${e.name} records`, header: cols, groups, total, shown: shownRows.length };
}

/** Every section of a layout over the context's records, in the layout's order. */
export function computeReport(layout: ReportLayout, ctx: InsightsContext): SectionResult[] {
  const scoped: InsightsContext = { ...ctx, range: layoutRange(layout, ctx.today) };
  return layout.sections.map((s) => {
    if (s.kind === "text") return { kind: "text", id: s.id, text: s.text };
    if (s.kind === "table") return computeTable(s, scoped);
    const problem = widgetProblem(ctx.doc, s.widget);
    if (problem) return { kind: "problem", id: s.id, message: problem };
    return { kind: "metric", id: s.id, result: computeWidget(s.widget, scoped) };
  });
}

/** A table section as CSV rows, grouped tables with the group in the first column. */
export function tableCsv(t: TableResult): { header: string[]; rows: string[][] } {
  const grouped = t.groups.some((g) => g.label !== null);
  return { header: grouped ? ["Group", ...t.header] : t.header, rows: t.groups.flatMap((g) => g.rows.map((r) => (grouped ? [g.label ?? "", ...r] : r))) };
}

// ---------- edits ----------

export type ReportEdit = { ok: true; doc: WeaveSpecDocument; reportId: string } | { ok: false; message: string };

const layoutsOf = (doc: WeaveSpecDocument): ReportLayout[] => doc.reportLayouts ?? [];
const withLayouts = (doc: WeaveSpecDocument, list: ReportLayout[]): WeaveSpecDocument => {
  const next = { ...doc, reportLayouts: list };
  if (list.length === 0) delete (next as { reportLayouts?: unknown }).reportLayouts;
  return next;
};

function checked(doc: WeaveSpecDocument, layout: ReportLayout): string | null {
  const parsed = ReportLayoutSchema.safeParse(layout);
  if (!parsed.success) return `The report is not valid: ${parsed.error.issues[0]?.message ?? "invalid"}.`;
  if (layout.range?.from && layout.range.to && layout.range.from > layout.range.to) return "The range starts after it ends.";
  for (const s of layout.sections) {
    if (s.kind === "table") {
      const p = tableProblem(doc, s);
      if (p) return p;
    }
    if (s.kind === "metric") {
      const p = widgetProblem(doc, s.widget);
      if (p) return p;
    }
  }
  return null;
}

export function saveLayout(doc: WeaveSpecDocument, layout: ReportLayout): ReportEdit {
  const name = layout.name.trim();
  if (name === "") return { ok: false, message: "Give the report a name." };
  const list = layoutsOf(doc);
  if (list.some((l) => l.id !== layout.id && l.name.toLowerCase() === name.toLowerCase())) return { ok: false, message: `A report named "${name}" already exists.` };
  if (!list.some((l) => l.id === layout.id) && list.length >= MAX_REPORTS) return { ok: false, message: `A project can have at most ${MAX_REPORTS} reports.` };
  const clean = { ...layout, name };
  const problem = checked(doc, clean);
  if (problem) return { ok: false, message: problem };
  const at = list.findIndex((l) => l.id === layout.id);
  const next = at >= 0 ? list.map((l, i) => (i === at ? clean : l)) : [...list, clean];
  return { ok: true, doc: withLayouts(doc, next), reportId: clean.id };
}

export function newLayout(doc: WeaveSpecDocument, name: string, salt: string): ReportLayout {
  return { id: stableId("rpt", name, salt, String(layoutsOf(doc).length)), name, sections: [] };
}

export function duplicateLayout(doc: WeaveSpecDocument, id: string, salt: string): ReportEdit {
  const source = layoutsOf(doc).find((l) => l.id === id);
  if (!source) return { ok: false, message: "The report no longer exists." };
  let name = `${source.name} copy`;
  for (let n = 2; layoutsOf(doc).some((l) => l.name.toLowerCase() === name.toLowerCase()); n++) name = `${source.name} copy ${n}`;
  const copy: ReportLayout = { ...structuredClone(source), id: stableId("rpt", source.id, "copy", salt), name: name.slice(0, 80), sections: source.sections.map((s, i) => ({ ...structuredClone(s), id: stableId("sec", source.id, salt, String(i)) })) };
  return saveLayout(doc, copy);
}

export function deleteLayout(doc: WeaveSpecDocument, id: string): ReportEdit {
  if (!layoutsOf(doc).some((l) => l.id === id)) return { ok: false, message: "The report no longer exists." };
  return { ok: true, doc: withLayouts(doc, layoutsOf(doc).filter((l) => l.id !== id)), reportId: id };
}

export function moveSection(layout: ReportLayout, sectionId: string, by: -1 | 1): ReportLayout {
  const i = layout.sections.findIndex((s) => s.id === sectionId);
  const j = i + by;
  if (i < 0 || j < 0 || j >= layout.sections.length) return layout;
  const sections = [...layout.sections];
  [sections[i], sections[j]] = [sections[j] as ReportSection, sections[i] as ReportSection];
  return { ...layout, sections };
}

/**
 * Two layouts that fit any model: an overview of counts and workflow outcomes, and a register of the first entity
 * that has no workflow, sorted by its key. Used to give a generated application starting reports.
 */
export function starterLayouts(doc: WeaveSpecDocument): ReportLayout[] {
  if (doc.entities.length === 0) return [];
  const withFlow = new Set(doc.workflows.flatMap((w) => (w.entityId ? [w.entityId] : [])));
  const flowEntity = doc.entities.find((e) => withFlow.has(e.id));
  const workflow = doc.workflows.find((w) => w.entityId === flowEntity?.id);
  const sections: ReportSection[] = [{ id: stableId("sec", "overview", "intro"), kind: "text", text: "Counts of every record type, and how the requests of the workflow ended. Every figure is computed from the records in this browser." }];
  for (const e of doc.entities.slice(0, 6)) sections.push({ id: stableId("sec", "overview", e.id), kind: "metric", widget: { id: stableId("wdg", "overview", e.id), kind: "recordCount", entityId: e.id, title: `${e.name} records` } satisfies DashboardWidget });
  if (flowEntity && workflow) {
    sections.push({ id: stableId("sec", "overview", "status"), kind: "metric", widget: { id: stableId("wdg", "overview", "status"), kind: "statusDistribution", entityId: flowEntity.id, workflowId: workflow.id, title: `${flowEntity.name} requests by state` } });
    sections.push({ id: stableId("sec", "overview", "completion"), kind: "metric", widget: { id: stableId("wdg", "overview", "completion"), kind: "completion", entityId: flowEntity.id, workflowId: workflow.id, title: "Completed and rejected requests" } });
  }
  const out: ReportLayout[] = [{ id: stableId("rpt", "starter", "overview"), name: "Overview", sections }];
  const master = doc.entities.find((e) => !withFlow.has(e.id)) ?? doc.entities[0];
  if (master) {
    const key = master.fields.find((f) => f.isPrimaryKey) ?? master.fields[0];
    const choice = master.fields.find((f) => f.fieldType === "enum") ?? master.fields.find((f) => f.fieldType === "string" && !f.isPrimaryKey && !f.foreignKey);
    out.push({
      id: stableId("rpt", "starter", "register", master.id),
      name: `${master.name} register`,
      sections: [
        { id: stableId("sec", "register", master.id, "table"), kind: "table", title: `All ${master.name} records`, entityId: master.id, columns: master.fields.slice(0, 8).map((f) => f.id), ...(key ? { sort: { fieldId: key.id, direction: "asc" as const } } : {}) },
        ...(choice ? [{ id: stableId("sec", "register", master.id, "chart"), kind: "metric" as const, widget: { id: stableId("wdg", "register", master.id), kind: "chart" as const, entityId: master.id, fieldId: choice.id, title: `${master.name} by ${choice.name}` } }] : []),
      ],
    });
  }
  return out.filter((l) => checked(doc, l) === null);
}
