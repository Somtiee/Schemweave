"use client";
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Database, Plus, X } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Table, Td, Th } from "@/components/ui/table";
import { can } from "@/core/app/access";
import { runQuery, operatorsFor, type Filter, type FilterOp } from "@/core/app/query";
import { describeReferences, displayName, formValues, referencesTo, targetFieldOf, valueToText, type RecordRow } from "@/core/app/records";
import { DEFAULT_PAGE_SIZE, orderedColumns, workflowForEntity, type ResolvedPage } from "@/core/app/resolve";
import type { Entity, Field } from "@/core/weavespec/schema";
import { createRecord, deleteRecord, updateRecord, versionOf, type AppContext } from "@/storage/repositories/app";
import { EntityForm } from "./EntityForm";
import { RecordHistory } from "./RecordHistory";
import { InstanceActions } from "./InstanceActions";
import { useFlows, type Rt } from "./runtime";

const OP_LABEL: Record<FilterOp, string> = { eq: "is", contains: "contains", gte: "at least", lte: "at most", empty: "is empty", notEmpty: "is not empty" };

export const ctxOf = (rt: Rt): AppContext => ({ projectId: rt.projectId, doc: rt.doc, actorRole: rt.role, versionId: rt.versionId });

/** What a stored value looks like in a table: a referenced record by name, yes and no, everything else as stored. */
export function cellText(rt: Rt, field: Field, row: RecordRow): string {
  const text = valueToText(row.fields[field.name]);
  if (text === "") return "";
  const target = targetFieldOf(rt.doc, field);
  if (target) {
    const hit = rt.data.records.find((r) => r.entityId === target.entity.id && valueToText(r.fields[target.field.name]) === text);
    return hit ? displayName(target.entity, hit) : text;
  }
  if (field.fieldType === "boolean") return text === "true" ? "Yes" : text === "false" ? "No" : text;
  return text;
}

function FilterBar({ entity, filters, onChange, rt }: { entity: Entity; filters: Filter[]; onChange: (f: Filter[]) => void; rt: Rt }) {
  const [field, setField] = useState(entity.fields[0]?.name ?? "");
  const f = entity.fields.find((x) => x.name === field);
  const ops = f ? operatorsFor(f) : [];
  const [op, setOp] = useState<FilterOp>("contains");
  const [value, setValue] = useState("");
  const effectiveOp = ops.includes(op) ? op : (ops[0] ?? "eq");
  const choices = f?.fieldType === "enum" ? (f.enumValues ?? []) : f?.fieldType === "boolean" ? ["true", "false"] : f ? (() => {
    const t = targetFieldOf(rt.doc, f);
    return t ? rt.data.records.filter((r) => r.entityId === t.entity.id).map((r) => valueToText(r.fields[t.field.name])) : null;
  })() : null;
  const needsValue = effectiveOp !== "empty" && effectiveOp !== "notEmpty";
  return (
    <div className="space-y-2" data-testid="filters">
      <form
        className="flex flex-wrap items-end gap-2"
        aria-label="Add a filter"
        onSubmit={(e) => {
          e.preventDefault();
          if (!f || (needsValue && value.trim() === "")) return;
          onChange([...filters, { field, op: effectiveOp, ...(needsValue ? { value: value.trim() } : {}) }]);
          setValue("");
        }}
      >
        <label className="space-y-1 text-xs font-medium">
          Filter field
          <Select value={field} onChange={(e) => setField(e.target.value)} className="min-h-9 py-1 text-sm" data-testid="filter-field">
            {entity.fields.map((x) => (
              <option key={x.id} value={x.name}>
                {x.name}
              </option>
            ))}
          </Select>
        </label>
        <label className="space-y-1 text-xs font-medium">
          Condition
          <Select value={effectiveOp} onChange={(e) => setOp(e.target.value as FilterOp)} className="min-h-9 py-1 text-sm" data-testid="filter-op">
            {ops.map((o) => (
              <option key={o} value={o}>
                {OP_LABEL[o]}
              </option>
            ))}
          </Select>
        </label>
        {needsValue ? (
          <label className="space-y-1 text-xs font-medium">
            Value
            {choices ? (
              <Select value={value} onChange={(e) => setValue(e.target.value)} className="min-h-9 py-1 text-sm" data-testid="filter-value">
                <option value="">Choose…</option>
                {choices.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            ) : (
              <Input value={value} onChange={(e) => setValue(e.target.value)} className="min-h-9 py-1 text-sm" data-testid="filter-value" />
            )}
          </label>
        ) : null}
        <Button type="submit" size="sm" variant="secondary" data-testid="filter-add">
          Add filter
        </Button>
      </form>
      {filters.length > 0 ? (
        <ul className="flex flex-wrap gap-2" aria-label="Active filters">
          {filters.map((x, i) => (
            <li key={i}>
              <button type="button" onClick={() => onChange(filters.filter((_, k) => k !== i))} className="inline-flex min-h-8 items-center gap-1 rounded-full border border-border-strong bg-surface-2 px-3 text-xs" data-testid="filter-chip" aria-label={`Remove filter ${x.field} ${OP_LABEL[x.op]} ${x.value ?? ""}`}>
                {x.field} {OP_LABEL[x.op]} {x.value ?? ""}
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function Detail({ rt, entity, row, rp, onClose, onEdit }: { rt: Rt; entity: Entity; row: RecordRow; rp: ResolvedPage; onClose: () => void; onEdit: () => void }) {
  const flows = useFlows(rt.data);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const inst = rt.data.instances.find((i) => i.instance.recordId === row.id);
  const flow = inst?.instance.version ? flows.get(`${inst.instance.version.id}|${inst.workflowId}`) : undefined;
  const refs = useMemo(() => referencesTo(rt.doc, entity, row, (() => {
    const all: Record<string, RecordRow[]> = {};
    for (const r of rt.data.records) (all[r.entityId] ??= []).push(r);
    return all;
  })()), [rt.doc, rt.data.records, entity, row]);
  const activity = rt.data.audit.filter((a) => a.subjectId === row.id || (inst && a.subjectId === inst.id)).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  const locked = inst !== undefined;
  const canEdit = can(rt.doc, rt.role, entity.id, "update");
  const canDelete = can(rt.doc, rt.role, entity.id, "delete");
  const remove = async () => {
    const out = await deleteRecord(ctxOf(rt), entity.id, row.id, versionOf(row));
    if (out.ok) {
      setConfirm(false);
      rt.flash(`Deleted ${displayName(entity, row)}.`);
      rt.reload();
      onClose();
    } else setError(out.message);
  };
  return (
    <section className="space-y-5" aria-labelledby="record-heading" data-testid="record-detail">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" size="sm" onClick={onClose} data-testid="back-to-list">
          <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Back to the list
        </Button>
        <h2 id="record-heading" className="text-xl font-semibold tracking-tight">
          <UntrustedText value={displayName(entity, row)} />
        </h2>
        {canEdit ? (
          <Button size="sm" onClick={onEdit} disabled={locked} data-testid="edit-record" title={locked ? "This record changes through its workflow" : undefined}>
            Edit
          </Button>
        ) : null}
        {canDelete ? (
          <Button size="sm" variant="danger" onClick={() => setConfirm(true)} disabled={locked} data-testid="delete-record">
            Delete
          </Button>
        ) : null}
      </div>
      {locked ? <p className="text-sm text-muted" data-testid="locked-note">This record belongs to a workflow. It changes through the workflow actions below, so it cannot be edited or deleted directly.</p> : null}
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
      <Card>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2" data-testid="record-fields">
          {entity.fields.map((f) => (
            <div key={f.id}>
              <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{f.name}</dt>
              <dd className="text-sm" data-testid={`value-${f.name}`}>
                {cellText(rt, f, row) === "" ? <span className="text-muted">(blank)</span> : <UntrustedText value={cellText(rt, f, row)} />}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs text-muted">
          Created {row.createdAt.slice(0, 16).replace("T", " ")} UTC{row.updatedAt && row.updatedAt !== row.createdAt ? `, changed ${row.updatedAt.slice(0, 16).replace("T", " ")} UTC` : ""}
        </p>
      </Card>
      {inst ? (
        <Card className="space-y-3" data-testid="workflow-panel">
          <h3 className="text-base font-semibold">Workflow</h3>
          <InstanceActions rt={rt} instance={inst.instance} flow={flow} />
          <div className="overflow-x-auto">
            <Table caption="Workflow history of this record">
              <thead>
                <tr>
                  <Th>Step</Th>
                  <Th>Event</Th>
                  <Th>By</Th>
                  <Th>From</Th>
                  <Th>To</Th>
                </tr>
              </thead>
              <tbody data-testid="workflow-history">
                {inst.instance.history.map((h) => (
                  <tr key={`${h.seq}-${h.transitionId}`}>
                    <Td className="tabular-nums">{h.seq}</Td>
                    <Td className="font-mono text-xs">{h.automatic ? "automatic" : h.event}</Td>
                    <Td>{h.actorRole ?? ""}</Td>
                    <Td>{flow?.states.get(h.from)?.label ?? h.from}</Td>
                    <Td>{flow?.states.get(h.to)?.label ?? h.to}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        </Card>
      ) : null}
      <RecordHistory rt={rt} entity={entity} row={row} canRestore={canEdit} />
      <section aria-labelledby="record-activity" className="space-y-2">
        <h3 id="record-activity" className="text-base font-semibold">
          Activity
        </h3>
        {activity.length === 0 ? <p className="text-sm text-muted">No activity is recorded for this record.</p> : null}
        <ul className="space-y-1 text-sm" data-testid="record-activity">
          {activity.map((a) => (
            <li key={a.id}>
              <span className="font-mono text-xs">{a.actionCode}</span> by {a.actor} <span className="text-xs text-muted">{a.timestamp.slice(0, 16).replace("T", " ")} UTC</span>
            </li>
          ))}
        </ul>
      </section>
      {confirm ? (
        <Modal open onClose={() => setConfirm(false)} label={`Delete ${displayName(entity, row)}`}>
          <div className="space-y-3" data-testid="delete-dialog">
            <h2 className="text-lg font-semibold">Delete {displayName(entity, row)}?</h2>
            <p className="text-sm">This removes the record from this browser. It cannot be undone.</p>
            {refs.length > 0 ? (
              <p role="alert" className="text-sm text-danger" data-testid="delete-blocked">
                It is used by {describeReferences(refs)}, so it cannot be deleted until those are changed or deleted.
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setConfirm(false)}>
                Keep it
              </Button>
              <Button variant="danger" disabled={refs.length > 0} onClick={() => void remove()} data-testid="confirm-delete">
                Delete
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}
      <span hidden>{rp.page.id}</span>
    </section>
  );
}

/** The list, search, filters, sorting, pagination, create form and detail of one entity. */
export function RecordsView({ rt, rp }: { rt: Rt; rp: ResolvedPage }) {
  const entity = rp.entity as Entity;
  const table = rp.table as NonNullable<ResolvedPage["table"]>;
  const form = rp.form as NonNullable<ResolvedPage["form"]>;
  const [view, setView] = useState<{ kind: "list" } | { kind: "create" } | { kind: "detail" | "edit"; id: string }>({ kind: "list" });
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<Filter[]>([]);
  const sortField = table.sortFieldId ? entity.fields.find((f) => f.id === table.sortFieldId)?.name : undefined;
  const [sort, setSort] = useState<{ field: string; direction: "asc" | "desc" } | undefined>(sortField ? { field: sortField, direction: table.sortDirection ?? "asc" } : undefined);
  const [page, setPage] = useState(1);
  const workflow = workflowForEntity(rt.doc, entity.id);
  const flows = useFlows(rt.data);
  const rows = useMemo(() => rt.data.records.filter((r) => r.entityId === entity.id), [rt.data.records, entity.id]);
  const columns = useMemo(() => orderedColumns(entity, table), [entity, table]);
  const labels = (f: Field, key: string) => cellText(rt, f, { id: "", entityId: entity.id, fields: { [f.name]: key }, createdAt: "" });
  const result = useMemo(() => runQuery(entity, rows, { search, filters, ...(sort ? { sort } : {}), page, pageSize: table.pageSize ?? DEFAULT_PAGE_SIZE }, labels), [entity, rows, search, filters, sort, page, table.pageSize]); // eslint-disable-line react-hooks/exhaustive-deps
  const instanceOf = (id: string) => rt.data.instances.find((i) => i.instance.recordId === id);
  const stateOf = (id: string): { label: string; status: string } | null => {
    const inst = instanceOf(id);
    if (!inst) return null;
    const flow = inst.instance.version ? flows.get(`${inst.instance.version.id}|${inst.workflowId}`) : undefined;
    return { label: flow?.states.get(inst.instance.state)?.label ?? inst.instance.state, status: inst.instance.status };
  };
  const canCreate = can(rt.doc, rt.role, entity.id, "create");
  const cards = rp.page.layout === "cards";
  const compact = rt.app.density === "compact";

  if (!can(rt.doc, rt.role, entity.id, "read")) {
    return (
      <EmptyState title={`${rt.role} cannot see ${entity.name} records`} icon={<Database className="h-8 w-8 text-muted" aria-hidden="true" />}>
        <p>Choose another role to see them. Roles here are a local simulation.</p>
      </EmptyState>
    );
  }

  if (view.kind === "create") {
    return (
      <section className="space-y-4" aria-labelledby="new-heading">
        <h2 id="new-heading" className="text-xl font-semibold tracking-tight">
          {form.title ?? `New ${entity.name}`}
        </h2>
        {workflow ? <p className="text-sm text-muted">Saving starts the workflow &quot;{workflow.name}&quot;. {rt.mode === "draft" ? "This draft preview cannot start it: publish the application first." : ""}</p> : null}
        <EntityForm
          rt={rt}
          entity={entity}
          form={form}
          initial={{}}
          mode="create"
          onCancel={() => setView({ kind: "list" })}
          onSubmit={async (values) => {
            const out = await createRecord(ctxOf(rt), entity.id, values);
            if (out.ok) {
              rt.flash(`Created ${entity.name}.`);
              rt.reload();
              setView({ kind: "detail", id: out.value.id });
            }
            return out;
          }}
        />
      </section>
    );
  }

  if (view.kind === "detail" || view.kind === "edit") {
    const row = rows.find((r) => r.id === view.id);
    if (!row) {
      return (
        <EmptyState title="That record no longer exists">
          <Button onClick={() => setView({ kind: "list" })}>Back to the list</Button>
        </EmptyState>
      );
    }
    if (view.kind === "edit") {
      return (
        <section className="space-y-4" aria-labelledby="edit-heading">
          <h2 id="edit-heading" className="text-xl font-semibold tracking-tight">
            Edit {displayName(entity, row)}
          </h2>
          <EntityForm
            rt={rt}
            entity={entity}
            form={form}
            initial={formValues(entity, row)}
            mode="edit"
            onCancel={() => setView({ kind: "detail", id: row.id })}
            onSubmit={async (values) => {
              const out = await updateRecord(ctxOf(rt), entity.id, row.id, values, versionOf(row));
              if (out.ok) {
                rt.flash(`Saved ${entity.name}.`);
                rt.reload();
                setView({ kind: "detail", id: row.id });
              }
              return out;
            }}
          />
        </section>
      );
    }
    return <Detail rt={rt} entity={entity} row={row} rp={rp} onClose={() => setView({ kind: "list" })} onEdit={() => setView({ kind: "edit", id: row.id })} />;
  }

  const headerCell = (f: Field, label: string) => {
    const active = sort?.field === f.name;
    return (
      <Th key={f.id} aria-sort={active ? (sort?.direction === "asc" ? "ascending" : "descending") : undefined}>
        <button
          type="button"
          className="inline-flex items-center gap-1 font-semibold"
          data-testid={`sort-${f.name}`}
          onClick={() => {
            setPage(1);
            setSort(active && sort?.direction === "asc" ? { field: f.name, direction: "desc" } : { field: f.name, direction: "asc" });
          }}
        >
          {label}
          {active ? sort?.direction === "asc" ? <ArrowUp className="h-3 w-3" aria-hidden="true" /> : <ArrowDown className="h-3 w-3" aria-hidden="true" /> : null}
          <span className="sr-only">{active ? `, sorted ${sort?.direction === "asc" ? "ascending" : "descending"}. Activate to reverse.` : ", activate to sort"}</span>
        </button>
      </Th>
    );
  };

  return (
    <section className="space-y-4" aria-labelledby="list-heading">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="list-heading" className="text-xl font-semibold tracking-tight">
          {rp.page.title}
        </h2>
        <Badge data-testid="record-total">{result.total} record{result.total === 1 ? "" : "s"}</Badge>
        {canCreate ? (
          <Button size="sm" onClick={() => setView({ kind: "create" })} data-testid="new-record" className="ml-auto">
            <Plus className="h-4 w-4" aria-hidden="true" /> New {entity.name}
          </Button>
        ) : null}
      </div>
      <div className="space-y-3 rounded-lg border border-border bg-surface p-3">
        <label className="block max-w-md space-y-1 text-xs font-medium">
          Search {entity.name} records
          <Input type="search" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search every field" data-testid="search" />
        </label>
        <FilterBar entity={entity} filters={filters} onChange={(f) => { setFilters(f); setPage(1); }} rt={rt} />
      </div>
      {rows.length === 0 ? (
        <EmptyState title={`No ${entity.name} records yet`} icon={<Database className="h-8 w-8 text-muted" aria-hidden="true" />}>
          <p>{canCreate ? `Create the first one with the button above.` : `Records created by others will appear here.`}</p>
        </EmptyState>
      ) : result.total === 0 ? (
        <EmptyState title="No record matches" icon={<Database className="h-8 w-8 text-muted" aria-hidden="true" />}>
          <p>Change the search or remove a filter.</p>
          <Button variant="secondary" onClick={() => { setSearch(""); setFilters([]); }} data-testid="clear-filters">
            Clear search and filters
          </Button>
        </EmptyState>
      ) : cards ? (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="record-cards">
          {result.rows.map((row) => {
            const st = stateOf(row.id);
            return (
              <li key={row.id} className="rounded-lg border border-border bg-surface p-4" data-testid="record-card">
                <button type="button" className="text-left text-base font-semibold text-primary underline underline-offset-2" onClick={() => setView({ kind: "detail", id: row.id })} data-testid="open-record">
                  <UntrustedText value={displayName(entity, row)} />
                </button>
                {st ? <Badge className="ml-2" tone={st.status === "completed" ? "success" : st.status === "rejected" ? "danger" : "info"}>{st.label}</Badge> : null}
                <dl className="mt-2 space-y-1 text-sm">
                  {columns.slice(0, 4).map(({ field, label }) => (
                    <div key={field.id} className="flex gap-2">
                      <dt className="text-muted">{label}:</dt>
                      <dd className="min-w-0 truncate">
                        <UntrustedText value={cellText(rt, field, row)} />
                      </dd>
                    </div>
                  ))}
                </dl>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border" data-testid="record-table-wrap">
          <Table caption={`${entity.name} records`} className={compact ? "[&_td]:py-1 [&_th]:py-1" : ""}>
            <thead>
              <tr>
                {columns.map(({ field, label }, i) => (i === 0 ? headerCell(field, label) : headerCell(field, label)))}
                {workflow ? <Th>Status</Th> : null}
              </tr>
            </thead>
            <tbody data-testid="record-rows">
              {result.rows.map((row) => {
                const st = stateOf(row.id);
                return (
                  <tr key={row.id} data-testid="record-row">
                    {columns.map(({ field }, i) => (
                      <Td key={field.id} className={field.isPrimaryKey || i === 0 ? "font-medium" : isNumericField(field) ? "tabular-nums" : ""}>
                        {i === 0 ? (
                          <button type="button" className="text-left text-primary underline underline-offset-2" onClick={() => setView({ kind: "detail", id: row.id })} data-testid="open-record">
                            <UntrustedText value={cellText(rt, field, row) || displayName(entity, row)} />
                          </button>
                        ) : (
                          <UntrustedText value={cellText(rt, field, row)} />
                        )}
                      </Td>
                    ))}
                    {workflow ? (
                      <Td>
                        {st ? (
                          <Badge tone={st.status === "completed" ? "success" : st.status === "rejected" ? "danger" : "info"} data-testid="row-state">
                            {st.label}
                          </Badge>
                        ) : (
                          <span className="text-muted">no workflow</span>
                        )}
                      </Td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </div>
      )}
      {result.total > result.pageSize ? (
        <nav className="flex flex-wrap items-center gap-3" aria-label="Pages of records" data-testid="pagination">
          <Button size="sm" variant="secondary" disabled={result.page <= 1} onClick={() => setPage(result.page - 1)} data-testid="page-prev">
            <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Previous
          </Button>
          <span className="text-sm" data-testid="page-info" aria-live="polite">
            Page {result.page} of {result.pages}
          </span>
          <Button size="sm" variant="secondary" disabled={result.page >= result.pages} onClick={() => setPage(result.page + 1)} data-testid="page-next">
            Next <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </nav>
      ) : null}
    </section>
  );
}

const isNumericField = (f: Field): boolean => f.fieldType === "integer" || f.fieldType === "decimal" || f.fieldType === "currency";
