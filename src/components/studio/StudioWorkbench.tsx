"use client";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Plus, Smartphone, Monitor, Trash2, Wand2 } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import { LoadingState } from "@/components/shared/StateViews";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { describeFailure, useModeling, type Modeling } from "@/components/modeling/useModeling";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field as FormField, Input, Select } from "@/components/ui/input";
import { Tabs, panelId, useTabGroup } from "@/components/ui/tabs";
import { PageBuilder } from "./PageBuilder";
import { ACTIONS, PRESETS, PRESET_LABEL, STANDARD_ROLES, effectiveRoles, type Action, type Preset } from "@/core/app/access";
import { completeConfig, isNumeric, orderedColumns, orderedInputs } from "@/core/app/resolve";
import { addPage, addRole, addStandardRoles, addWidget, generateApp, moveColumn, moveFormInput, movePage, moveWidget, removePage, removeRole, removeWidget, setBranding, setRoleAccess, updateColumn, updateForm, updateFormInput, updatePage, updateTable, updateWidget } from "@/core/app/studio";
import { ACCENT_LABEL } from "@/core/app/themes";
import type { FlowEditResult } from "@/core/flow/edit";
import { widgetProblem } from "@/core/insights/widgets";
import { updateField } from "@/core/schema/edit";
import { ACCENTS, WIDGET_KINDS, type AppPage, type DashboardWidget, type WeaveSpecDocument, type WidgetKind } from "@/core/weavespec/schema";

type Run = (change: (doc: WeaveSpecDocument) => FlowEditResult, done: string) => Promise<string[] | null>;

const KIND_LABEL: Record<WidgetKind, string> = {
  recordCount: "Record count",
  chart: "Chart of the first choice field",
  statusDistribution: "Distribution of a field",
  pending: "Pending requests (workflow)",
  turnaround: "Approval turnaround (workflow)",
  completion: "Workflow completion rate",
  groupedTotal: "Grouped totals",
  timeSeries: "Records over time",
  lowStock: "Alert: at or below a level",
  dueDates: "Due and overdue dates",
  recent: "Latest records",
};
const PAGE_KINDS: ReadonlyArray<{ kind: AppPage["kind"]; label: string }> = [
  { kind: "dashboard", label: "Dashboard" },
  { kind: "records", label: "Records of an entity" },
  { kind: "approvals", label: "Approval queue" },
  { kind: "activity", label: "Activity history" },
  { kind: "reports", label: "Reports" },
  { kind: "custom", label: "Custom layout (build it in Page layout)" },
];

function Errors({ list }: { list: string[] }) {
  if (list.length === 0) return null;
  return (
    <ul role="alert" className="text-sm text-danger" data-testid="studio-errors">
      {list.map((e, i) => (
        <li key={i}>{e}</li>
      ))}
    </ul>
  );
}

function Row({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <li className="space-y-2 rounded-lg border border-border bg-surface p-3" data-testid={testId}>
      {children}
    </li>
  );
}

function Mover({ onUp, onDown, label }: { onUp: () => void; onDown: () => void; label: string }) {
  return (
    <span className="inline-flex gap-1">
      <Button size="sm" variant="secondary" onClick={onUp} aria-label={`Move ${label} up`} data-testid="move-up">
        <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
      </Button>
      <Button size="sm" variant="secondary" onClick={onDown} aria-label={`Move ${label} down`} data-testid="move-down">
        <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
      </Button>
    </span>
  );
}

// ---------- pages ----------

function PagesPanel({ doc, run }: { doc: WeaveSpecDocument; run: Run }) {
  const full = completeConfig(doc);
  const pages = full.appConfig?.pages ?? [];
  const roles = effectiveRoles(doc);
  const [errors, setErrors] = useState<string[]>([]);
  const [kind, setKind] = useState<AppPage["kind"]>("records");
  const [title, setTitle] = useState("");
  const [entityId, setEntityId] = useState(doc.entities[0]?.id ?? "");
  const go = async (change: (d: WeaveSpecDocument) => FlowEditResult, done: string) => setErrors((await run(change, done)) ?? []);
  return (
    <div className="space-y-4" data-testid="pages-panel">
      <div className="flex flex-wrap items-end gap-3">
        <FormField label="Navigation placement">
          <Select value={full.appConfig?.navigation ?? "sidebar"} onChange={(e) => { const { value } = e.target; void go((d) => setBranding(d, { navigation: value as "sidebar" | "top" }), "Changed the navigation."); }} data-testid="nav-placement">
            <option value="sidebar">Sidebar (menu on small screens)</option>
            <option value="top">Top bar (menu on small screens)</option>
          </Select>
        </FormField>
      </div>
      <ol className="space-y-3" aria-label="Pages in navigation order" data-testid="page-list">
        {pages.map((p) => (
          <PageRow key={`${p.id}:${JSON.stringify(p)}`} page={p} doc={full} roles={roles.map((r) => r.name)} go={go} />
        ))}
      </ol>
      <form
        className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface-2 p-3"
        aria-label="Add a page"
        onSubmit={(e) => {
          e.preventDefault();
          void go((d) => addPage(d, { kind, title, ...(kind === "records" ? { entityId } : {}) }), `Added the page ${title.trim()}.`).then(() => setTitle(""));
        }}
      >
        <FormField label="Page type">
          <Select value={kind} onChange={(e) => setKind(e.target.value as AppPage["kind"])} data-testid="new-page-kind">
            {PAGE_KINDS.map((k) => (
              <option key={k.kind} value={k.kind}>
                {k.label}
              </option>
            ))}
          </Select>
        </FormField>
        {kind === "records" ? (
          <FormField label="Entity">
            <Select value={entityId} onChange={(e) => setEntityId(e.target.value)} data-testid="new-page-entity">
              {doc.entities.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </Select>
          </FormField>
        ) : null}
        <FormField label="Page title" className="min-w-48 flex-1">
          <Input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} data-testid="new-page-title" />
        </FormField>
        <Button type="submit" disabled={title.trim() === ""} data-testid="add-page">
          <Plus className="h-4 w-4" aria-hidden="true" /> Add page
        </Button>
      </form>
      <Errors list={errors} />
    </div>
  );
}

function PageRow({ page, doc, roles, go }: { page: AppPage; doc: WeaveSpecDocument; roles: string[]; go: (c: (d: WeaveSpecDocument) => FlowEditResult, done: string) => Promise<void> }) {
  const [title, setTitle] = useState(page.title);
  const entity = doc.entities.find((e) => e.id === page.entityId);
  return (
    <Row testId="page-row">
      <div className="flex flex-wrap items-end gap-2">
        <FormField label="Title" className="min-w-40 flex-1">
          <Input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} data-testid="page-title" />
        </FormField>
        <Button size="sm" variant="secondary" onClick={() => void go((d) => updatePage(d, page.id, { title }), `Renamed the page ${title.trim()}.`)} data-testid="save-page-title">
          Save title
        </Button>
        <Badge>{PAGE_KINDS.find((k) => k.kind === page.kind)?.label}</Badge>
        {entity ? <Badge tone="info">{entity.name}</Badge> : null}
        <Mover label={`page ${page.title}`} onUp={() => void go((d) => movePage(d, page.id, -1), "Moved the page up.")} onDown={() => void go((d) => movePage(d, page.id, 1), "Moved the page down.")} />
        <Button size="sm" variant="danger" onClick={() => void go((d) => removePage(d, page.id), `Removed the page ${page.title}.`)} aria-label={`Remove page ${page.title}`} data-testid="remove-page">
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={page.nav !== false} onChange={(e) => { const { checked } = e.target; void go((d) => updatePage(d, page.id, { nav: checked }), "Changed the navigation."); }} data-testid="page-nav" />
          Show in the navigation
        </label>
        {page.kind === "records" ? (
          <label className="flex items-center gap-2">
            Layout
            <Select value={page.layout ?? "table"} onChange={(e) => { const { value } = e.target; void go((d) => updatePage(d, page.id, { layout: value as "table" | "cards" }), "Changed the layout."); }} className="min-h-9 w-auto py-1" data-testid="page-layout">
              <option value="table">Table</option>
              <option value="cards">Cards</option>
            </Select>
          </label>
        ) : null}
        {page.kind === "dashboard" ? (
          <label className="flex items-center gap-2">
            Columns
            <Select value={String(page.columns ?? 2)} onChange={(e) => { const { value } = e.target; void go((d) => updatePage(d, page.id, { columns: Number(value) as 1 | 2 | 3 }), "Changed the layout."); }} className="min-h-9 w-auto py-1" data-testid="page-columns">
              {[1, 2, 3].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </Select>
          </label>
        ) : null}
      </div>
      <fieldset className="text-sm">
        <legend className="text-xs font-medium text-muted">Visible to (none checked means every role)</legend>
        <div className="flex flex-wrap gap-3">
          {roles.map((r) => {
            const on = page.roles?.some((x) => x.toLowerCase() === r.toLowerCase()) ?? false;
            return (
              <label key={r} className="flex items-center gap-1.5">
                <input type="checkbox" checked={on} onChange={(e) => { const { checked } = e.target; void go((d) => updatePage(d, page.id, { roles: checked ? [...(page.roles ?? []), r] : (page.roles ?? []).filter((x) => x.toLowerCase() !== r.toLowerCase()) }), "Changed who sees the page."); }} data-testid="page-role" />
                {r}
              </label>
            );
          })}
        </div>
      </fieldset>
    </Row>
  );
}

// ---------- forms ----------

function FormsPanel({ doc, run }: { doc: WeaveSpecDocument; run: Run }) {
  const full = completeConfig(doc);
  const [entityId, setEntityId] = useState(doc.entities[0]?.id ?? "");
  const entity = full.entities.find((e) => e.id === entityId) ?? full.entities[0];
  const form = full.formDefinitions.find((f) => f.entityId === entity?.id);
  const [errors, setErrors] = useState<string[]>([]);
  const go = async (change: (d: WeaveSpecDocument) => FlowEditResult, done: string) => setErrors((await run(change, done)) ?? []);
  const [title, setTitle] = useState(form?.title ?? "");
  const [submit, setSubmit] = useState(form?.submitLabel ?? "");
  if (!entity || !form) return <p className="text-sm text-muted">Add an entity first.</p>;
  const inputs = orderedInputs(entity, form);
  return (
    <div className="space-y-4" data-testid="forms-panel">
      <FormField label="Form for" className="max-w-xs">
        <Select value={entity.id} onChange={(e) => setEntityId(e.target.value)} data-testid="form-entity">
          {full.entities.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </Select>
      </FormField>
      <div className="flex flex-wrap items-end gap-3" key={form.id}>
        <FormField label="Form title">
          <Input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} data-testid="form-title" />
        </FormField>
        <FormField label="Submit button text">
          <Input value={submit} maxLength={40} onChange={(e) => setSubmit(e.target.value)} data-testid="form-submit-label" />
        </FormField>
        <Button size="sm" variant="secondary" onClick={() => void go((d) => updateForm(d, form.id, { title, submitLabel: submit }), "Saved the form.")} data-testid="save-form">
          Save form
        </Button>
      </div>
      <ol className="space-y-3" aria-label={`Inputs of the ${entity.name} form`} data-testid="input-list">
        {inputs.map((i) => (
          <InputRow key={`${i.field.id}:${JSON.stringify(i.field)}:${i.label}:${i.hidden}:${i.help ?? ""}`} doc={full} entityId={entity.id} formId={form.id} input={i} go={go} />
        ))}
      </ol>
      <Errors list={errors} />
    </div>
  );
}

function InputRow({ doc, entityId, formId, input, go }: { doc: WeaveSpecDocument; entityId: string; formId: string; input: ReturnType<typeof orderedInputs>[number]; go: (c: (d: WeaveSpecDocument) => FlowEditResult, done: string) => Promise<void> }) {
  const f = input.field;
  const [label, setLabel] = useState(input.label === f.name ? "" : input.label);
  const [help, setHelp] = useState(input.help ?? "");
  const [min, setMin] = useState(f.validation?.min ?? "");
  const [max, setMax] = useState(f.validation?.max ?? "");
  const [len, setLen] = useState(f.validation?.maxLength !== undefined ? String(f.validation.maxLength) : "");
  const [dflt, setDflt] = useState(f.defaultValue ?? "");
  const numeric = isNumeric(f.fieldType);
  const textual = f.fieldType === "string";
  const save = () =>
    go((d) => {
      const a = updateFormInput(d, formId, f.id, { label: label.trim() === "" ? null : label, help: help.trim() === "" ? null : help });
      if (!a.ok) return a;
      return updateField(a.doc, entityId, f.id, {
        defaultValue: dflt.trim() === "" ? null : dflt.trim(),
        validation: { ...(numeric ? { min: min.trim() === "" ? null : min.trim(), max: max.trim() === "" ? null : max.trim() } : {}), ...(textual ? { maxLength: len.trim() === "" ? null : Number(len) } : {}) },
      });
    }, `Saved ${f.name}.`);
  return (
    <Row testId="input-row">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="text-sm" data-testid="input-field">
          {f.name}
        </strong>
        <Badge>{f.fieldType}</Badge>
        {f.isPrimaryKey ? <Badge tone="info">key</Badge> : null}
        <Mover label={`field ${f.name}`} onUp={() => void go((d) => moveFormInput(d, formId, f.id, -1), `Moved ${f.name} up.`)} onDown={() => void go((d) => moveFormInput(d, formId, f.id, 1), `Moved ${f.name} down.`)} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Label shown on the form" hint={`Leave empty to use "${f.name}"`}>
          <Input value={label} maxLength={100} onChange={(e) => setLabel(e.target.value)} data-testid="input-label" />
        </FormField>
        <FormField label="Help text">
          <Input value={help} maxLength={200} onChange={(e) => setHelp(e.target.value)} data-testid="input-help" />
        </FormField>
        <FormField label="Default value">
          <Input value={dflt} maxLength={200} onChange={(e) => setDflt(e.target.value)} data-testid="input-default" />
        </FormField>
        {numeric ? (
          <>
            <FormField label="Smallest allowed value">
              <Input value={min} onChange={(e) => setMin(e.target.value)} inputMode="decimal" data-testid="input-min" />
            </FormField>
            <FormField label="Largest allowed value">
              <Input value={max} onChange={(e) => setMax(e.target.value)} inputMode="decimal" data-testid="input-max" />
            </FormField>
          </>
        ) : null}
        {textual ? (
          <FormField label="Longest allowed text">
            <Input value={len} onChange={(e) => setLen(e.target.value)} inputMode="numeric" data-testid="input-maxlength" />
          </FormField>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={f.required === true} onChange={(e) => { const { checked } = e.target; void go((d) => updateField(d, entityId, f.id, { required: checked }), `${f.name} is now ${checked ? "required" : "optional"}.`); }} data-testid="input-required" />
          Required
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={input.hidden} onChange={(e) => { const { checked } = e.target; void go((d) => updateFormInput(d, formId, f.id, { hidden: checked }), `${f.name} is now ${checked ? "hidden" : "shown"}.`); }} data-testid="input-hidden" />
          Hidden on the form
        </label>
        <Button size="sm" onClick={() => void save()} data-testid="save-input">
          Save {f.name}
        </Button>
      </div>
      <span hidden>{doc.workspaceMeta.id}</span>
    </Row>
  );
}

// ---------- tables ----------

function TablesPanel({ doc, run }: { doc: WeaveSpecDocument; run: Run }) {
  const full = completeConfig(doc);
  const [entityId, setEntityId] = useState(doc.entities[0]?.id ?? "");
  const entity = full.entities.find((e) => e.id === entityId) ?? full.entities[0];
  const table = full.tableDefinitions.find((t) => t.entityId === entity?.id);
  const [errors, setErrors] = useState<string[]>([]);
  const go = async (change: (d: WeaveSpecDocument) => FlowEditResult, done: string) => setErrors((await run(change, done)) ?? []);
  if (!entity || !table) return <p className="text-sm text-muted">Add an entity first.</p>;
  const columns = orderedColumns(entity, table, false);
  return (
    <div className="space-y-4" data-testid="tables-panel">
      <div className="flex flex-wrap items-end gap-3">
        <FormField label="Table for">
          <Select value={entity.id} onChange={(e) => setEntityId(e.target.value)} data-testid="table-entity">
            {full.entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Rows per page">
          <Select value={String(table.pageSize ?? 10)} onChange={(e) => { const { value } = e.target; void go((d) => updateTable(d, table.id, { pageSize: Number(value) }), "Saved the page size."); }} data-testid="table-page-size">
            {[5, 10, 25, 50, 100].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Sort by">
          <Select value={table.sortFieldId ?? ""} onChange={(e) => { const { value } = e.target; void go((d) => updateTable(d, table.id, { sortFieldId: value === "" ? null : value }), "Saved the sort order."); }} data-testid="table-sort-field">
            <option value="">(order of creation)</option>
            {entity.fields.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Direction">
          <Select value={table.sortDirection ?? "asc"} onChange={(e) => { const { value } = e.target; void go((d) => updateTable(d, table.id, { sortDirection: value as "asc" | "desc" }), "Saved the sort order."); }} data-testid="table-sort-direction">
            <option value="asc">Ascending</option>
            <option value="desc">Descending</option>
          </Select>
        </FormField>
      </div>
      <ol className="space-y-2" aria-label={`Columns of the ${entity.name} table`} data-testid="column-list">
        {columns.map((c) => (
          <ColumnRow key={`${c.field.id}:${c.label}:${c.visible}`} tableId={table.id} column={c} go={go} />
        ))}
      </ol>
      <Errors list={errors} />
    </div>
  );
}

function ColumnRow({ tableId, column, go }: { tableId: string; column: ReturnType<typeof orderedColumns>[number]; go: (c: (d: WeaveSpecDocument) => FlowEditResult, done: string) => Promise<void> }) {
  const f = column.field;
  const [label, setLabel] = useState(column.label === f.name ? "" : column.label);
  return (
    <Row testId="column-row">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={column.visible} onChange={(e) => { const { checked } = e.target; void go((d) => updateColumn(d, tableId, f.id, { visible: checked }), `${f.name} is now ${checked ? "shown" : "hidden"} in the table.`); }} data-testid="column-visible" />
          <strong data-testid="column-field">{f.name}</strong>
        </label>
        <FormField label="Heading" className="min-w-40">
          <Input value={label} maxLength={100} onChange={(e) => setLabel(e.target.value)} data-testid="column-label" />
        </FormField>
        <Button size="sm" variant="secondary" onClick={() => void go((d) => updateColumn(d, tableId, f.id, { label: label.trim() === "" ? null : label }), `Saved the heading of ${f.name}.`)} data-testid="save-column">
          Save heading
        </Button>
        <Mover label={`column ${f.name}`} onUp={() => void go((d) => moveColumn(d, tableId, f.id, -1), `Moved ${f.name} left.`)} onDown={() => void go((d) => moveColumn(d, tableId, f.id, 1), `Moved ${f.name} right.`)} />
      </div>
    </Row>
  );
}

// ---------- dashboards ----------

const emptyWidget = (doc: WeaveSpecDocument): Omit<DashboardWidget, "id"> => ({ kind: "recordCount", entityId: doc.entities[0]?.id ?? "" });

function DashboardsPanel({ doc, run }: { doc: WeaveSpecDocument; run: Run }) {
  const full = completeConfig(doc);
  const dashboards = full.dashboardDefinitions;
  const [dashId, setDashId] = useState(dashboards[0]?.id ?? "");
  const dash = dashboards.find((d) => d.id === dashId) ?? dashboards[0];
  const [draft, setDraft] = useState<Omit<DashboardWidget, "id">>(() => emptyWidget(doc));
  const [errors, setErrors] = useState<string[]>([]);
  const go = async (change: (d: WeaveSpecDocument) => FlowEditResult, done: string) => setErrors((await run(change, done)) ?? []);
  const entity = full.entities.find((e) => e.id === draft.entityId);
  const problem = widgetProblem(full, { ...draft, id: "draft" });
  if (!dash) return <p className="text-sm text-muted">Add an entity first.</p>;
  const set = (patch: Partial<DashboardWidget>) => setDraft((d) => ({ ...d, ...patch }) as Omit<DashboardWidget, "id">);
  const fieldSelect = (label: string, key: "fieldId" | "groupFieldId" | "dateFieldId", filter: (t: string) => boolean, testId: string, optional = false) => (
    <FormField label={label}>
      <Select value={draft[key] ?? ""} onChange={(e) => set({ [key]: e.target.value === "" ? undefined : e.target.value })} data-testid={testId}>
        <option value="">{optional ? "(the day it was created)" : "Choose…"}</option>
        {(entity?.fields ?? []).filter((f) => filter(f.fieldType)).map((f) => (
          <option key={f.id} value={f.id}>
            {f.name}
          </option>
        ))}
      </Select>
    </FormField>
  );
  const needsWorkflow = ["pending", "turnaround", "completion"].includes(draft.kind);
  return (
    <div className="space-y-4" data-testid="dashboards-panel">
      {dashboards.length > 1 ? (
        <FormField label="Dashboard" className="max-w-xs">
          <Select value={dash.id} onChange={(e) => setDashId(e.target.value)}>
            {dashboards.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title ?? d.id}
              </option>
            ))}
          </Select>
        </FormField>
      ) : null}
      <ol className="space-y-2" aria-label="Metrics on the dashboard" data-testid="widget-list">
        {dash.widgets.map((w) => (
          <WidgetRow key={`${w.id}:${w.title ?? ""}`} dashboardId={dash.id} widget={w} doc={full} go={go} />
        ))}
      </ol>
      <form
        className="space-y-3 rounded-lg border border-border bg-surface-2 p-3"
        aria-label="Add a metric"
        onSubmit={(e) => {
          e.preventDefault();
          void go((d) => addWidget(d, dash.id, draft), "Added the metric.");
        }}
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <FormField label="Metric">
            <Select value={draft.kind} onChange={(e) => set({ kind: e.target.value as WidgetKind })} data-testid="widget-kind">
              {WIDGET_KINDS.filter((k) => k !== "chart").map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Entity">
            <Select value={draft.entityId} onChange={(e) => setDraft({ kind: draft.kind, entityId: e.target.value })} data-testid="widget-entity">
              {full.entities.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField label="Title (optional)">
            <Input value={draft.title ?? ""} maxLength={100} onChange={(e) => set({ title: e.target.value === "" ? undefined : e.target.value })} data-testid="widget-title" />
          </FormField>
          {draft.kind === "statusDistribution" ? fieldSelect("Field to count", "fieldId", (t) => !isNumeric(t), "widget-field") : null}
          {draft.kind === "groupedTotal" ? (
            <>
              {fieldSelect("Group by", "groupFieldId", (t) => !isNumeric(t), "widget-group")}
              <FormField label="Calculation">
                <Select value={draft.aggregate ?? "sum"} onChange={(e) => set({ aggregate: e.target.value as "count" | "sum" | "average" })} data-testid="widget-aggregate">
                  <option value="sum">Sum</option>
                  <option value="average">Average</option>
                  <option value="count">Count</option>
                </Select>
              </FormField>
              {(draft.aggregate ?? "sum") !== "count" ? fieldSelect("Numeric field", "fieldId", isNumeric, "widget-field") : null}
            </>
          ) : null}
          {draft.kind === "timeSeries" ? (
            <>
              {fieldSelect("Date field", "dateFieldId", (t) => t === "date" || t === "datetime", "widget-date", true)}
              <FormField label="Calculation">
                <Select value={draft.aggregate ?? "count"} onChange={(e) => set({ aggregate: e.target.value as "count" | "sum" })} data-testid="widget-aggregate">
                  <option value="count">Count</option>
                  <option value="sum">Sum</option>
                </Select>
              </FormField>
              {draft.aggregate === "sum" ? fieldSelect("Numeric field", "fieldId", isNumeric, "widget-field") : null}
            </>
          ) : null}
          {draft.kind === "lowStock" ? (
            <>
              {fieldSelect("Numeric field to watch", "fieldId", isNumeric, "widget-field")}
              <FormField label="Alert at or below">
                <Input value={draft.threshold ?? ""} onChange={(e) => set({ threshold: e.target.value })} inputMode="decimal" data-testid="widget-threshold" />
              </FormField>
            </>
          ) : null}
          {draft.kind === "dueDates" ? (
            <>
              {fieldSelect("Due date field", "dateFieldId", (t) => t === "date" || t === "datetime", "widget-date")}
              <FormField label="Days ahead">
                <Input value={draft.days !== undefined ? String(draft.days) : ""} onChange={(e) => set({ days: e.target.value === "" ? undefined : Number(e.target.value) })} inputMode="numeric" data-testid="widget-days" />
              </FormField>
            </>
          ) : null}
          {needsWorkflow ? (
            <FormField label="Workflow">
              <Select value={draft.workflowId ?? ""} onChange={(e) => set({ workflowId: e.target.value === "" ? undefined : e.target.value })} data-testid="widget-workflow">
                <option value="">Choose…</option>
                {full.workflows.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </Select>
            </FormField>
          ) : null}
        </div>
        {problem ? (
          <p className="text-xs text-muted" data-testid="widget-hint">
            {problem}
          </p>
        ) : null}
        <Button type="submit" disabled={problem !== null} data-testid="add-widget">
          <Plus className="h-4 w-4" aria-hidden="true" /> Add metric
        </Button>
      </form>
      <Errors list={errors} />
    </div>
  );
}

function WidgetRow({ dashboardId, widget, doc, go }: { dashboardId: string; widget: DashboardWidget; doc: WeaveSpecDocument; go: (c: (d: WeaveSpecDocument) => FlowEditResult, done: string) => Promise<void> }) {
  const [title, setTitle] = useState(widget.title ?? "");
  const entity = doc.entities.find((e) => e.id === widget.entityId);
  return (
    <Row testId="widget-row">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-40">
          <p className="text-sm font-semibold" data-testid="widget-name">
            {KIND_LABEL[widget.kind]}
          </p>
          <p className="text-xs text-muted">
            <UntrustedText value={entity?.name ?? "missing entity"} />
          </p>
        </div>
        <FormField label="Title" className="min-w-40 flex-1">
          <Input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} data-testid="widget-row-title" />
        </FormField>
        <Button size="sm" variant="secondary" onClick={() => void go((d) => updateWidget(d, dashboardId, widget.id, { title: title.trim() === "" ? undefined : title.trim() }), "Saved the metric.")}>
          Save title
        </Button>
        <Mover label={`metric ${KIND_LABEL[widget.kind]}`} onUp={() => void go((d) => moveWidget(d, dashboardId, widget.id, -1), "Moved the metric up.")} onDown={() => void go((d) => moveWidget(d, dashboardId, widget.id, 1), "Moved the metric down.")} />
        <Button size="sm" variant="danger" onClick={() => void go((d) => removeWidget(d, dashboardId, widget.id), "Removed the metric.")} aria-label={`Remove metric ${KIND_LABEL[widget.kind]}`} data-testid="remove-widget">
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </div>
    </Row>
  );
}

// ---------- roles ----------

function RolesPanel({ doc, run }: { doc: WeaveSpecDocument; run: Run }) {
  const [errors, setErrors] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [preset, setPreset] = useState<Preset>("custom");
  const go = async (change: (d: WeaveSpecDocument) => FlowEditResult, done: string) => setErrors((await run(change, done)) ?? []);
  return (
    <div className="space-y-4" data-testid="roles-panel">
      <div className="rounded-lg border border-warning bg-surface-2 p-3 text-sm" role="note" data-testid="roles-notice">
        <strong>Roles are a local simulation.</strong> They decide what the generated application shows and allows for the role a person chooses in this browser. They are not accounts, sign-in or security: anyone using this browser can choose any role, and the records are stored in this browser only.
      </div>
      {doc.roles.length === 0 ? <p className="text-sm text-muted">The model defines no role, so the application offers one built-in Administrator. Add roles below.</p> : null}
      <ol className="space-y-3" aria-label="Roles" data-testid="role-list">
        {doc.roles.map((r) => (
          <Row key={`${r.id}:${JSON.stringify(r.access)}`} testId="role-row">
            <div className="flex flex-wrap items-end gap-3">
              <strong className="min-w-28 text-sm" data-testid="role-name">
                {r.name}
              </strong>
              <FormField label="Access">
                <Select value={r.access?.preset ?? "staff"} onChange={(e) => { const { value } = e.target; void go((d) => setRoleAccess(d, r.id, { preset: value as Preset, ...(value === "custom" ? { entities: {} } : {}) }), `Changed the access of ${r.name}.`); }} data-testid="role-preset">
                  {PRESETS.map((p) => (
                    <option key={p} value={p}>
                      {PRESET_LABEL[p]}
                    </option>
                  ))}
                </Select>
              </FormField>
              <Button size="sm" variant="danger" onClick={() => void go((d) => removeRole(d, r.id), `Removed the role ${r.name}.`)} aria-label={`Remove role ${r.name}`} data-testid="remove-role">
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
            {r.access?.preset === "custom" ? (
              <div className="space-y-2 text-sm" data-testid="custom-access">
                {doc.entities.map((e) => (
                  <fieldset key={e.id} className="flex flex-wrap items-center gap-3">
                    <legend className="sr-only">{`${r.name} access to ${e.name}`}</legend>
                    <span className="w-28 font-medium">{e.name}</span>
                    {ACTIONS.map((a: Action) => {
                      const on = r.access?.entities?.[e.id]?.includes(a) ?? false;
                      return (
                        <label key={a} className="flex items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={on}
                            onChange={(ev) => {
                              const cur = new Set(r.access?.entities?.[e.id] ?? []);
                              if (ev.target.checked) cur.add(a);
                              else cur.delete(a);
                              void go((d) => setRoleAccess(d, r.id, { preset: "custom", entities: { ...(r.access?.entities ?? {}), [e.id]: [...cur] }, ...(r.access?.reports !== undefined ? { reports: r.access.reports } : {}) }), `Changed the access of ${r.name}.`);
                            }}
                            data-testid={`access-${e.name}-${a}`}
                          />
                          {a}
                        </label>
                      );
                    })}
                  </fieldset>
                ))}
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={r.access.reports === true} onChange={(ev) => void go((d) => setRoleAccess(d, r.id, { preset: "custom", entities: r.access?.entities ?? {}, reports: ev.target.checked }), `Changed the access of ${r.name}.`)} />
                  May open reports
                </label>
              </div>
            ) : null}
          </Row>
        ))}
      </ol>
      <div className="flex flex-wrap items-end gap-3">
        <Button variant="secondary" onClick={() => void go((d) => addStandardRoles(d, STANDARD_ROLES), "Added the standard roles.")} data-testid="add-standard-roles">
          Add the standard roles
        </Button>
      </div>
      <form
        className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-surface-2 p-3"
        aria-label="Add a role"
        onSubmit={(e) => {
          e.preventDefault();
          void go((d) => addRole(d, name, preset), `Added the role ${name.trim()}.`).then(() => setName(""));
        }}
      >
        <FormField label="Role name">
          <Input value={name} maxLength={64} onChange={(e) => setName(e.target.value)} data-testid="new-role-name" />
        </FormField>
        <FormField label="Starts as">
          <Select value={preset} onChange={(e) => setPreset(e.target.value as Preset)} data-testid="new-role-preset">
            {PRESETS.map((p) => (
              <option key={p} value={p}>
                {PRESET_LABEL[p]}
              </option>
            ))}
          </Select>
        </FormField>
        <Button type="submit" disabled={name.trim() === ""} data-testid="add-role">
          Add role
        </Button>
      </form>
      <Errors list={errors} />
    </div>
  );
}

// ---------- branding ----------

function BrandingPanel({ doc, run }: { doc: WeaveSpecDocument; run: Run }) {
  const config = doc.appConfig;
  const [name, setName] = useState(config?.name ?? "");
  const [tagline, setTagline] = useState(config?.tagline ?? "");
  const [logo, setLogo] = useState(config?.logoText ?? "");
  const [errors, setErrors] = useState<string[]>([]);
  const go = async (change: (d: WeaveSpecDocument) => FlowEditResult, done: string) => setErrors((await run(change, done)) ?? []);
  return (
    <div className="space-y-4" data-testid="branding-panel">
      <form
        className="grid gap-3 sm:grid-cols-2"
        aria-label="Branding"
        onSubmit={(e) => {
          e.preventDefault();
          void go((d) => setBranding(d, { name: name === "" ? null : name, tagline: tagline === "" ? null : tagline, logoText: logo === "" ? null : logo }), "Saved the branding.");
        }}
      >
        <FormField label="Application name" hint={`Empty uses the project name "${doc.workspaceMeta.name}"`}>
          <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} data-testid="brand-name" />
        </FormField>
        <FormField label="Tagline">
          <Input value={tagline} maxLength={120} onChange={(e) => setTagline(e.target.value)} data-testid="brand-tagline" />
        </FormField>
        <FormField label="Logo letters (1 to 3)">
          <Input value={logo} maxLength={3} onChange={(e) => setLogo(e.target.value)} data-testid="brand-logo" />
        </FormField>
        <div className="flex items-end">
          <Button type="submit" data-testid="save-branding">
            Save branding
          </Button>
        </div>
      </form>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Accent color" hint="Every accent keeps text readable in the light and the dark theme (WCAG AA).">
          <Select value={config?.accent ?? "forest"} onChange={(e) => { const { value } = e.target; void go((d) => setBranding(d, { accent: value as (typeof ACCENTS)[number] }), "Changed the accent color."); }} data-testid="brand-accent">
            {ACCENTS.map((a) => (
              <option key={a} value={a}>
                {ACCENT_LABEL[a]}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Density">
          <Select value={config?.density ?? "comfortable"} onChange={(e) => { const { value } = e.target; void go((d) => setBranding(d, { density: value as "comfortable" | "compact" }), "Changed the density."); }} data-testid="brand-density">
            <option value="comfortable">Comfortable</option>
            <option value="compact">Compact tables</option>
          </Select>
        </FormField>
      </div>
      <p className="text-xs text-muted">Light and dark themes follow the theme control in the application header, as in the builder.</p>
      <Errors list={errors} />
    </div>
  );
}

// ---------- preview ----------

function PreviewPanel({ doc, tick }: { doc: WeaveSpecDocument; tick: number }) {
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const full = completeConfig(doc);
  const pages = full.appConfig?.pages ?? [];
  const [page, setPage] = useState("");
  const src = `/runtime?source=draft&preview=1${page ? `&page=${encodeURIComponent(page)}` : ""}`;
  return (
    <div className="space-y-3" data-testid="preview-panel">
      <div className="flex flex-wrap items-end gap-3">
        <div role="radiogroup" aria-label="Preview size" className="flex gap-2">
          {(["desktop", "mobile"] as const).map((d) => (
            <button key={d} type="button" role="radio" aria-checked={device === d} onClick={() => setDevice(d)} className={`inline-flex min-h-10 items-center gap-2 rounded-md border px-3 text-sm ${device === d ? "border-primary bg-primary-soft font-semibold text-primary" : "border-border-strong bg-surface"}`} data-testid={`preview-${d}`}>
              {d === "desktop" ? <Monitor className="h-4 w-4" aria-hidden="true" /> : <Smartphone className="h-4 w-4" aria-hidden="true" />}
              {d === "desktop" ? "Desktop" : "Phone (390 px)"}
            </button>
          ))}
        </div>
        <FormField label="Page">
          <Select value={page} onChange={(e) => setPage(e.target.value)} data-testid="preview-page">
            <option value="">First page</option>
            {pages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </Select>
        </FormField>
        <Link href="/runtime?source=draft" className="text-sm text-primary underline underline-offset-2" target="_blank" rel="noopener noreferrer">
          Open the draft application in a new tab
        </Link>
      </div>
      <p className="text-xs text-muted">The preview is the real generated application running the unpublished draft. Records you create in it are real records of this project.</p>
      <div className="overflow-x-auto rounded-lg border border-border bg-surface-2 p-2">
        <iframe key={`${device}:${page}:${tick}`} title={`Application preview, ${device}`} src={src} className={`mx-auto block rounded-md border border-border bg-bg ${device === "mobile" ? "h-[720px] w-[392px] max-w-full" : "h-[680px] w-full"}`} data-testid="preview-frame" />
      </div>
    </div>
  );
}

// ---------- the workbench ----------

export function StudioWorkbench() {
  const m = useModeling();
  const group = useTabGroup();
  const [tab, setTab] = useState("pages");
  const [tick, setTick] = useState(0);
  const doc = m.doc;
  const run: Run = useMemoRun(m, () => setTick((t) => t + 1));
  if (m.loading || !doc) return <LoadingState />;
  if (doc.entities.length === 0) {
    return (
      <EmptyState title="Nothing to generate an application from" icon={<Wand2 className="h-8 w-8 text-muted" aria-hidden="true" />}>
        <p>An application is generated from the entities of the model. Add entities in the schema designer first, or start from a sample project.</p>
        <p>
          <Link href="/schema" className="text-primary underline underline-offset-2">
            Open the schema designer
          </Link>
        </p>
      </EmptyState>
    );
  }
  const saved = (doc.appConfig?.pages.length ?? 0) > 0;
  return (
    <div className="space-y-5" data-testid="studio">
      <div className="rounded-lg border border-primary bg-primary-soft p-3 text-sm" role="note" data-testid="builder-banner">
        <strong>Builder.</strong> You are configuring the application. The application people use is a separate page: it runs on a published version and has its own frame and navigation.
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Badge tone={saved ? "success" : "warning"} data-testid="app-config-state">
          {saved ? "Application configuration saved in the draft" : "Application derived from the model, not saved yet"}
        </Badge>
        {!saved ? (
          <Button size="sm" onClick={() => void run(generateApp, "Generated the application. Its forms, tables, dashboard and pages are now saved in the draft and editable.")} data-testid="generate-app">
            <Wand2 className="h-3.5 w-3.5" aria-hidden="true" /> Generate and save the application
          </Button>
        ) : null}
        <Link href="/runtime?source=draft" className="text-sm text-primary underline underline-offset-2" data-testid="open-draft-app">
          Open the draft application
        </Link>
        <Link href="/publish" className="text-sm text-primary underline underline-offset-2">
          Publish
        </Link>
      </div>
      <p role="status" aria-live="polite" className="min-h-5 text-sm text-muted" data-testid="studio-message">
        {m.message}
      </p>
      <Tabs
        group={group}
        label="Studio sections"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "pages", label: "Pages and navigation" },
          { id: "layout", label: "Page layout" },
          { id: "forms", label: "Forms" },
          { id: "tables", label: "Tables" },
          { id: "dashboards", label: "Dashboard metrics" },
          { id: "roles", label: "Roles" },
          { id: "branding", label: "Branding and theme" },
          { id: "preview", label: "Preview" },
        ]}
      />
      <div role="tabpanel" id={panelId(group, tab)} aria-labelledby={`${group}-tab-${tab}`}>
        {tab === "pages" ? <PagesPanel doc={doc} run={run} /> : null}
        {tab === "layout" ? <PageBuilder doc={doc} run={run} /> : null}
        {tab === "forms" ? <FormsPanel doc={doc} run={run} /> : null}
        {tab === "tables" ? <TablesPanel doc={doc} run={run} /> : null}
        {tab === "dashboards" ? <DashboardsPanel doc={doc} run={run} /> : null}
        {tab === "roles" ? <RolesPanel doc={doc} run={run} /> : null}
        {tab === "branding" ? <BrandingPanel doc={doc} run={run} /> : null}
        {tab === "preview" ? <PreviewPanel doc={doc} tick={tick} /> : null}
      </div>
    </div>
  );
}

function useMemoRun(m: Modeling, onSaved: () => void): Run {
  return useMemo<Run>(
    () => async (change, done) => {
      const out = await m.apply((d) => {
        const r = change(d);
        return r.ok ? { ok: true, doc: r.doc } : { ok: false, issues: r.issues };
      }, { done });
      if (out.ok) {
        onSaved();
        return null;
      }
      return out.reason === "REFUSED" ? out.issues.map((i) => i.message) : [describeFailure(out)];
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [m.apply, onSaved],
  );
}
