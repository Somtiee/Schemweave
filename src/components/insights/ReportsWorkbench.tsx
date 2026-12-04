"use client";
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Copy, FileText, Plus, Printer, Trash2 } from "lucide-react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { WidgetCard } from "@/components/app/Widgets";
import { insightsData, today, type Rt } from "@/components/app/runtime";
import { useModeling } from "@/components/modeling/useModeling";
import { toCsv } from "@/core/insights/csv";
import { computeReport, deleteLayout, duplicateLayout, moveSection, newLayout, saveLayout, tableCsv, type ReportEdit, type TableResult } from "@/core/insights/reports";
import { resultTable } from "@/core/insights/widgets";
import { stableId } from "@/core/schema/ids";
import { REPORT_FILTER_OPS, WIDGET_KINDS, type ReportLayout, type ReportSection, type WeaveSpecDocument } from "@/core/weavespec/schema";
import { downloadText } from "@/lib/download";

const OP_LABEL: Record<(typeof REPORT_FILTER_OPS)[number], string> = { eq: "is", neq: "is not", contains: "contains", gte: "at least", lte: "at most", empty: "is empty", notEmpty: "is not empty" };
const WIDGET_LABEL: Record<(typeof WIDGET_KINDS)[number], string> = { recordCount: "Record count", chart: "Bar chart of a field", statusDistribution: "Workflow states", pending: "Pending requests", turnaround: "Approval turnaround", completion: "Completion rate", groupedTotal: "Grouped total", timeSeries: "Over time (line)", lowStock: "At or below a level", dueDates: "Due dates", recent: "Recent records" };
const slug = (s: string) => s.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "report";

function TableView({ t }: { t: TableResult }) {
  return (
    <div className="space-y-2" data-testid="report-table">
      {t.groups.map((g, i) => (
        <div key={i} className="max-w-full overflow-x-auto">
          {g.label !== null ? <p className="text-sm font-semibold" data-testid="report-group">{g.label} ({g.rows.length})</p> : null}
          <Table caption={`${t.title}${g.label !== null ? `, group ${g.label}` : ""}`}>
            <thead><tr>{t.header.map((h) => <Th key={h}>{h}</Th>)}</tr></thead>
            <tbody>
              {g.rows.map((r, k) => <tr key={g.recordIds[k]}>{r.map((c, j) => <Td key={j}><UntrustedText value={c} /></Td>)}</tr>)}
            </tbody>
          </Table>
        </div>
      ))}
      <p className="text-xs text-muted" data-testid="report-table-count">{t.shown} of {t.total} record{t.total === 1 ? "" : "s"}</p>
    </div>
  );
}

function SectionEditor({ doc, section, onChange }: { doc: WeaveSpecDocument; section: ReportSection; onChange: (s: ReportSection) => void }) {
  if (section.kind === "text") {
    return (
      <Field label="Text">
        <textarea className="block min-h-16 w-full rounded-md border border-border-strong bg-surface p-2 text-sm" maxLength={2000} value={section.text} onChange={(e) => onChange({ ...section, text: e.target.value || " " })} data-testid="sec-text" />
      </Field>
    );
  }
  const entity = doc.entities.find((e) => e.id === (section.kind === "table" ? section.entityId : section.widget.entityId));
  const fields = entity?.fields ?? [];
  const entityPicker = (value: string, set: (id: string) => void) => (
    <Field label="Records of">
      <Select value={value} onChange={(e) => set(e.target.value)} data-testid="sec-entity">
        {doc.entities.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
      </Select>
    </Field>
  );
  if (section.kind === "metric") {
    const w = section.widget;
    const set = (patch: Partial<typeof w>) => onChange({ ...section, widget: { ...w, ...patch } });
    const fieldPicker = (label: string, key: "fieldId" | "groupFieldId" | "dateFieldId") => (
      <Field label={label}>
        <Select value={w[key] ?? ""} onChange={(e) => set({ [key]: e.target.value || undefined })} data-testid={`sec-${key}`}>
          <option value="">(none)</option>
          {fields.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </Select>
      </Field>
    );
    return (
      <div className="grid gap-2 sm:grid-cols-3">
        <Field label="Metric and chart">
          <Select value={w.kind} onChange={(e) => set({ kind: e.target.value as typeof w.kind })} data-testid="sec-kind">
            {WIDGET_KINDS.map((k) => <option key={k} value={k}>{WIDGET_LABEL[k]}</option>)}
          </Select>
        </Field>
        {entityPicker(w.entityId, (id) => set({ entityId: id, fieldId: undefined, groupFieldId: undefined, dateFieldId: undefined }))}
        <Field label="Title"><Input value={w.title ?? ""} maxLength={100} onChange={(e) => set({ title: e.target.value || undefined })} data-testid="sec-title" /></Field>
        {fieldPicker("Field", "fieldId")}
        {fieldPicker("Group by", "groupFieldId")}
        {fieldPicker("Date field", "dateFieldId")}
        {["pending", "turnaround", "completion", "statusDistribution"].includes(w.kind) ? (
          <Field label="Workflow">
            <Select value={w.workflowId ?? ""} onChange={(e) => set({ workflowId: e.target.value || undefined })} data-testid="sec-workflow">
              <option value="">(none)</option>
              {doc.workflows.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </Select>
          </Field>
        ) : null}
        {["groupedTotal", "timeSeries"].includes(w.kind) ? (
          <Field label="Aggregate">
            <Select value={w.aggregate ?? "count"} onChange={(e) => set({ aggregate: e.target.value as "count" | "sum" | "average" })}>
              <option value="count">count</option><option value="sum">sum</option><option value="average">average</option>
            </Select>
          </Field>
        ) : null}
        {w.kind === "lowStock" ? <Field label="Alert level"><Input value={w.threshold ?? ""} onChange={(e) => set({ threshold: e.target.value || undefined })} /></Field> : null}
      </div>
    );
  }
  const s = section;
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-3">
        {entityPicker(s.entityId, (id) => {
          const first = doc.entities.find((e) => e.id === id)?.fields.slice(0, 6).map((f) => f.id) ?? [];
          onChange({ ...s, entityId: id, columns: first, filters: [], groupBy: undefined, sort: undefined });
        })}
        <Field label="Title"><Input value={s.title ?? ""} maxLength={100} onChange={(e) => onChange({ ...s, title: e.target.value || undefined })} data-testid="sec-title" /></Field>
        <Field label="At most this many rows"><Input type="number" min={1} max={1000} value={s.limit ?? ""} onChange={(e) => onChange({ ...s, limit: Number(e.target.value) || undefined })} /></Field>
      </div>
      <fieldset className="flex flex-wrap gap-x-3 gap-y-1">
        <legend className="text-sm font-medium">Columns</legend>
        {fields.map((f) => (
          <label key={f.id} className="flex min-h-8 items-center gap-1 text-sm">
            <input type="checkbox" className="h-6 w-6" checked={s.columns.includes(f.id)} onChange={(e) => onChange({ ...s, columns: e.target.checked ? [...s.columns, f.id] : s.columns.filter((c) => c !== f.id) })} data-testid={`sec-col-${f.name}`} />
            <UntrustedText value={f.name} />
          </label>
        ))}
      </fieldset>
      <div className="grid gap-2 sm:grid-cols-3">
        <Field label="Group by">
          <Select value={s.groupBy ?? ""} onChange={(e) => onChange({ ...s, groupBy: e.target.value || undefined })} data-testid="sec-group">
            <option value="">(no grouping)</option>
            {fields.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </Select>
        </Field>
        <Field label="Sort by">
          <Select value={s.sort?.fieldId ?? ""} onChange={(e) => onChange({ ...s, sort: e.target.value ? { fieldId: e.target.value, direction: s.sort?.direction ?? "asc" } : undefined })} data-testid="sec-sort">
            <option value="">(order of creation)</option>
            {fields.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </Select>
        </Field>
        <Field label="Direction">
          <Select value={s.sort?.direction ?? "asc"} disabled={!s.sort} onChange={(e) => s.sort && onChange({ ...s, sort: { ...s.sort, direction: e.target.value as "asc" | "desc" } })} data-testid="sec-direction">
            <option value="asc">ascending</option><option value="desc">descending</option>
          </Select>
        </Field>
      </div>
      <div className="space-y-1">
        <p className="text-sm font-medium">Filters (all must match)</p>
        {(s.filters ?? []).map((f, i) => (
          <div key={i} className="flex flex-wrap gap-1" data-testid="sec-filter">
            <Select className="w-auto" value={f.fieldId} onChange={(e) => onChange({ ...s, filters: (s.filters ?? []).map((x, k) => (k === i ? { ...x, fieldId: e.target.value } : x)) })} aria-label={`Filter ${i + 1} field`}>
              {fields.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </Select>
            <Select className="w-auto" value={f.op} onChange={(e) => onChange({ ...s, filters: (s.filters ?? []).map((x, k) => (k === i ? { ...x, op: e.target.value as typeof f.op } : x)) })} aria-label={`Filter ${i + 1} comparison`}>
              {REPORT_FILTER_OPS.map((o) => <option key={o} value={o}>{OP_LABEL[o]}</option>)}
            </Select>
            {f.op === "empty" || f.op === "notEmpty" ? null : <Input className="w-40" value={f.value ?? ""} onChange={(e) => onChange({ ...s, filters: (s.filters ?? []).map((x, k) => (k === i ? { ...x, value: e.target.value } : x)) })} aria-label={`Filter ${i + 1} value`} data-testid="sec-filter-value" />}
            <Button size="sm" variant="ghost" onClick={() => onChange({ ...s, filters: (s.filters ?? []).filter((_, k) => k !== i) })} aria-label={`Remove filter ${i + 1}`}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></Button>
          </div>
        ))}
        {fields[0] && (s.filters ?? []).length < 10 ? <Button size="sm" variant="ghost" onClick={() => onChange({ ...s, filters: [...(s.filters ?? []), { fieldId: (fields[0] as { id: string }).id, op: "eq", value: "" }] })} data-testid="sec-add-filter"><Plus className="h-3.5 w-3.5" aria-hidden="true" />Filter</Button> : null}
      </div>
    </div>
  );
}

/**
 * Saved report layouts on the analytics page: create, rename, duplicate, delete, reorder sections, choose metrics,
 * charts, columns, filters, grouping, sorting and a date range, then view, export and print. Every figure comes from
 * the records of this project, recomputed whenever they change.
 */
export function ReportsWorkbench({ rt }: { rt: Rt }) {
  const m = useModeling();
  const doc = m.doc ?? rt.doc;
  const layouts = useMemo(() => doc.reportLayouts ?? [], [doc]);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<ReportLayout | null>(null);
  const [error, setError] = useState("");
  const current = draft ?? layouts.find((l) => l.id === selected) ?? layouts[0] ?? null;
  const data = useMemo(() => insightsData(rt.data), [rt.data]);
  const results = useMemo(() => (current ? computeReport(current, { doc, data, range: {}, tzOffsetMinutes: new Date().getTimezoneOffset(), today: today() }) : []), [current, doc, data]);
  const salt = () => String(Date.now());

  const persist = async (edit: (d: WeaveSpecDocument) => ReportEdit, done: string) => {
    setError("");
    let id: string | null = null;
    const out = await m.apply((d) => {
      const r = edit(d);
      if (!r.ok) {
        setError(r.message);
        return { ok: false, issues: [{ code: "SCHEMA_VIOLATION", path: "reportLayouts", message: r.message }] };
      }
      id = r.reportId;
      return { ok: true, doc: r.doc };
    }, { done });
    if (out.ok) {
      setDraft(null);
      if (id) setSelected(id);
    }
  };
  const addSection = (kind: ReportSection["kind"]) => {
    if (!current) return;
    const entity = doc.entities[0];
    if (!entity && kind !== "text") return;
    const id = stableId("sec", current.id, salt());
    const section: ReportSection =
      kind === "text" ? { id, kind, text: "Notes for this report." }
      : kind === "metric" ? { id, kind, widget: { id: stableId("wdg", id), kind: "recordCount", entityId: (entity as { id: string }).id } }
      : { id, kind, entityId: (entity as { id: string }).id, columns: (entity as { fields: Array<{ id: string }> }).fields.slice(0, 6).map((f) => f.id) };
    setDraft({ ...current, sections: [...current.sections, section] });
  };

  return (
    <section aria-labelledby="reports-h" className="space-y-4" data-testid="reports">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <h2 id="reports-h" className="flex items-center gap-2 text-lg font-semibold tracking-tight"><FileText className="h-4 w-4" aria-hidden="true" />Saved reports</h2>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => void persist((d) => saveLayout(d, newLayout(d, `Report ${(d.reportLayouts ?? []).length + 1}`, salt())), "Created a report.")} data-testid="report-new"><Plus className="h-3.5 w-3.5" aria-hidden="true" />New report</Button>
          {current && !draft ? <Button size="sm" variant="secondary" onClick={() => void persist((d) => duplicateLayout(d, current.id, salt()), "Duplicated the report.")} data-testid="report-duplicate"><Copy className="h-3.5 w-3.5" aria-hidden="true" />Duplicate</Button> : null}
          {current && !draft ? <Button size="sm" variant="ghost" onClick={() => void persist((d) => deleteLayout(d, current.id), "Deleted the report.")} data-testid="report-delete"><Trash2 className="h-3.5 w-3.5" aria-hidden="true" />Delete</Button> : null}
        </div>
      </div>
      {layouts.length === 0 && !draft ? <p className="text-sm text-muted print:hidden">No report is saved yet. Create one to choose its metrics, charts and tables.</p> : null}
      {layouts.length > 0 ? (
        <div className="flex flex-wrap gap-2 print:hidden" role="group" aria-label="Reports">
          {layouts.map((l) => (
            <Button key={l.id} size="sm" variant={current?.id === l.id ? "primary" : "secondary"} aria-pressed={current?.id === l.id} onClick={() => { setDraft(null); setSelected(l.id); }} data-testid="report-tab">
              <UntrustedText value={l.name} />
            </Button>
          ))}
        </div>
      ) : null}
      {current ? (
        <>
          <div className="space-y-3 rounded-lg border border-border p-3 print:hidden" data-testid="report-editor">
            <div className="grid gap-2 sm:grid-cols-4">
              <Field label="Report name"><Input value={(draft ?? current).name} maxLength={80} onChange={(e) => setDraft({ ...(draft ?? current), name: e.target.value })} data-testid="report-name" /></Field>
              <Field label="Records created">
                <Select value={current.range?.days ? `days:${current.range.days}` : current.range?.from || current.range?.to ? "fixed" : "all"} onChange={(e) => {
                  const v = e.target.value;
                  setDraft({ ...current, range: v === "all" ? undefined : v === "fixed" ? { from: today(), to: today() } : { days: Number(v.split(":")[1]) } });
                }} data-testid="report-range">
                  <option value="all">at any time</option>
                  <option value="days:7">in the last 7 days</option>
                  <option value="days:30">in the last 30 days</option>
                  <option value="days:90">in the last 90 days</option>
                  <option value="fixed">between two dates</option>
                </Select>
              </Field>
              {current.range && !current.range.days ? (
                <>
                  <Field label="From"><Input type="date" value={current.range.from ?? ""} onChange={(e) => setDraft({ ...current, range: { ...current.range, from: e.target.value || undefined } })} /></Field>
                  <Field label="To"><Input type="date" value={current.range.to ?? ""} onChange={(e) => setDraft({ ...current, range: { ...current.range, to: e.target.value || undefined } })} /></Field>
                </>
              ) : null}
            </div>
            <ol className="space-y-2">
              {current.sections.map((s, i) => (
                <li key={s.id} className="space-y-2 rounded-md border border-border bg-surface p-2" data-testid="report-section" data-kind={s.kind}>
                  <div className="flex items-center gap-1">
                    <Badge>{s.kind === "metric" ? "metric" : s.kind === "table" ? "table" : "text"}</Badge>
                    <span className="flex-1 text-xs text-muted">Section {i + 1}</span>
                    <Button size="sm" variant="ghost" className="min-h-8" onClick={() => setDraft(moveSection(current, s.id, -1))} disabled={i === 0} aria-label={`Move section ${i + 1} up`} data-testid="sec-up"><ArrowUp className="h-3.5 w-3.5" aria-hidden="true" /></Button>
                    <Button size="sm" variant="ghost" className="min-h-8" onClick={() => setDraft(moveSection(current, s.id, 1))} disabled={i === current.sections.length - 1} aria-label={`Move section ${i + 1} down`} data-testid="sec-down"><ArrowDown className="h-3.5 w-3.5" aria-hidden="true" /></Button>
                    <Button size="sm" variant="ghost" className="min-h-8" onClick={() => setDraft({ ...current, sections: current.sections.filter((x) => x.id !== s.id) })} aria-label={`Remove section ${i + 1}`} data-testid="sec-remove"><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></Button>
                  </div>
                  <SectionEditor doc={doc} section={s} onChange={(next) => setDraft({ ...current, sections: current.sections.map((x) => (x.id === s.id ? next : x)) })} />
                </li>
              ))}
            </ol>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => addSection("metric")} data-testid="report-add-metric"><Plus className="h-3.5 w-3.5" aria-hidden="true" />Metric or chart</Button>
              <Button size="sm" variant="secondary" onClick={() => addSection("table")} data-testid="report-add-table"><Plus className="h-3.5 w-3.5" aria-hidden="true" />Record table</Button>
              <Button size="sm" variant="secondary" onClick={() => addSection("text")} data-testid="report-add-text"><Plus className="h-3.5 w-3.5" aria-hidden="true" />Text</Button>
              {draft ? (
                <>
                  <Button size="sm" onClick={() => void persist((d) => saveLayout(d, draft), `Saved the report ${draft.name.trim()}.`)} data-testid="report-save">Save the report</Button>
                  <Button size="sm" variant="ghost" onClick={() => { setDraft(null); setError(""); }}>Discard changes</Button>
                </>
              ) : null}
            </div>
            {draft ? <p className="text-xs text-muted" data-testid="report-unsaved">Unsaved changes. The view below already shows them.</p> : null}
            {error ? <p role="alert" className="text-sm text-danger" data-testid="report-error"><UntrustedText value={error} /></p> : null}
          </div>
          <div className="space-y-3" data-testid="report-view">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold"><UntrustedText value={current.name} /></h3>
              <Button size="sm" variant="secondary" className="print:hidden" onClick={() => window.print()} data-testid="report-print"><Printer className="h-3.5 w-3.5" aria-hidden="true" />Print or save as PDF</Button>
            </div>
            {results.map((r) => (
              <div key={r.id} data-testid="report-result" data-kind={r.kind}>
                {r.kind === "text" ? <p className="whitespace-pre-wrap text-sm"><UntrustedText value={r.text} /></p> : null}
                {r.kind === "problem" ? <p className="text-sm text-danger" data-testid="report-problem"><UntrustedText value={r.message} /></p> : null}
                {r.kind === "metric" ? <WidgetCard result={r.result} onExport={(w) => { const t = resultTable(w); downloadText(`${slug(current.name)}-${slug(w.title)}.csv`, toCsv(t.header, t.rows), "text/csv"); }} /> : null}
                {r.kind === "table" ? (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-semibold"><UntrustedText value={r.title} /></h4>
                      <Button size="sm" variant="ghost" className="print:hidden" onClick={() => { const t = tableCsv(r); downloadText(`${slug(current.name)}-${slug(r.title)}.csv`, toCsv(t.header, t.rows), "text/csv"); }} data-testid="report-table-csv">Download CSV</Button>
                    </div>
                    <TableView t={r} />
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </>
      ) : null}
    </section>
  );
}
