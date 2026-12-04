"use client";
import { useMemo, useState } from "react";
import { BarChart3 } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { can } from "@/core/app/access";
import { valueToText } from "@/core/app/records";
import { toCsv } from "@/core/insights/csv";
import { validateRange, type DateRange } from "@/core/insights/range";
import { computeDashboard, resultTable, type WidgetResult } from "@/core/insights/widgets";
import type { DashboardWidget } from "@/core/weavespec/schema";
import { downloadText } from "@/lib/download";
import { insightsData, today, type Rt } from "./runtime";
import { WidgetCard } from "./Widgets";

const slug = (s: string) => s.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "export";

/** Metrics over the real records, instances and audit events, with an optional date range and CSV export. */
export function InsightsPanel({ rt, widgets, showRange = false, exportable = false, columns = 2 }: { rt: Rt; widgets: readonly DashboardWidget[]; showRange?: boolean; exportable?: boolean; columns?: number }) {
  const [applied, setApplied] = useState<DateRange>({});
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const data = useMemo(() => insightsData(rt.data), [rt.data]);
  const results = useMemo(() => computeDashboard(widgets, { doc: rt.doc, data, range: applied, tzOffsetMinutes: new Date().getTimezoneOffset(), today: today() }), [widgets, rt.doc, data, applied]);

  const apply = () => {
    const next: DateRange = { ...(from ? { from } : {}), ...(to ? { to } : {}) };
    const problem = validateRange(next);
    // An invalid range keeps the previous range and its metrics (Requirement 21.7).
    if (problem) setError(`${problem.code}: ${problem.message}. The previous range is still shown.`);
    else {
      setError(null);
      setApplied(next);
    }
  };
  const exportResult = (r: WidgetResult) => {
    const t = resultTable(r);
    downloadText(`${slug(rt.app.name)}-${slug(r.title)}.csv`, toCsv(t.header, t.rows), "text/csv");
  };

  return (
    <div className="space-y-4" data-testid="insights">
      {showRange ? (
        <form
          className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface p-3"
          aria-label="Date range"
          onSubmit={(e) => {
            e.preventDefault();
            apply();
          }}
        >
          <Field label="From (local date)">
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} data-testid="range-from" />
          </Field>
          <Field label="To (local date)">
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} data-testid="range-to" />
          </Field>
          <Button type="submit" variant="secondary" data-testid="range-apply">
            Apply range
          </Button>
          <p className="text-xs text-muted" data-testid="range-current">
            {applied.from || applied.to ? `Showing ${applied.from ?? "the start"} to ${applied.to ?? "today"}, by the day each record was created.` : "Showing all records."}
          </p>
          {error ? (
            <p role="alert" className="w-full text-sm text-danger" data-testid="range-error">
              {error}
            </p>
          ) : null}
        </form>
      ) : null}
      {results.length === 0 ? (
        <EmptyState title="No metrics yet" icon={<BarChart3 className="h-8 w-8 text-muted" aria-hidden="true" />}>
          <p>This dashboard has no metric. Add some in the studio.</p>
        </EmptyState>
      ) : (
        <div className={`grid gap-4 ${columns >= 3 ? "lg:grid-cols-3" : columns === 1 ? "" : "lg:grid-cols-2"}`} data-testid="widgets">
          {results.map((r) => (
            <WidgetCard key={r.id} result={r} {...(exportable ? { onExport: exportResult } : {})} />
          ))}
        </div>
      )}
    </div>
  );
}

/** One CSV per entity the role may read: every field of every record, as stored. */
/** `all` skips the role check: the builder owns its own records. A generated application passes its acting role instead. */
export function EntityExports({ rt, all = false }: { rt: Rt; all?: boolean }) {
  const readable = rt.doc.entities.filter((e) => all || can(rt.doc, rt.role, e.id, "read"));
  if (readable.length === 0) return null;
  return (
    <section aria-labelledby="exports-heading" className="space-y-2" data-testid="entity-exports">
      <h2 id="exports-heading" className="text-base font-semibold">
        Export records
      </h2>
      <p className="text-xs text-muted">One CSV file per entity, with every field of every record. Cells that a spreadsheet could read as a formula are marked with a leading apostrophe.</p>
      <div className="flex flex-wrap gap-2">
        {readable.map((e) => {
          const rows = rt.data.records.filter((r) => r.entityId === e.id);
          return (
            <Button
              key={e.id}
              size="sm"
              variant="secondary"
              data-testid="export-entity"
              data-entity={e.name}
              onClick={() => downloadText(`${slug(rt.app.name)}-${slug(e.name)}.csv`, toCsv(e.fields.map((f) => f.name), rows.map((r) => e.fields.map((f) => valueToText(r.fields[f.name])))), "text/csv")}
            >
              {e.name} ({rows.length})
            </Button>
          );
        })}
      </div>
    </section>
  );
}
