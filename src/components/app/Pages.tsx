"use client";
import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, ClipboardCheck, History, Lock } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { canViewReports } from "@/core/app/access";
import { displayName } from "@/core/app/records";
import { defaultWidgets, allIds, labelField, type ResolvedPage } from "@/core/app/resolve";
import { availableEvents, recordOf } from "@/core/flow/engine";
import { EntityExports, InsightsPanel } from "./Insights";
import { InstanceActions } from "./InstanceActions";
import { flowKey, useFlows, type Rt } from "./runtime";
import { cellText } from "./RecordsView";

export function DashboardView({ rt, rp }: { rt: Rt; rp: ResolvedPage }) {
  const widgets = rp.dashboard?.widgets ?? [];
  return (
    <section className="space-y-4" aria-labelledby="dash-heading">
      <h2 id="dash-heading" className="text-xl font-semibold tracking-tight">
        {rp.dashboard?.title ?? rp.page.title}
      </h2>
      <InsightsPanel rt={rt} widgets={widgets} columns={rp.page.columns ?? 2} />
    </section>
  );
}

export function ReportsView({ rt, rp }: { rt: Rt; rp: ResolvedPage }) {
  const widgets = useMemo(() => rt.app.pages.find((p) => p.dashboard)?.dashboard?.widgets ?? defaultWidgets(rt.doc, allIds(rt.doc)), [rt.app.pages, rt.doc]);
  if (!canViewReports(rt.doc, rt.role)) {
    return (
      <EmptyState title={`${rt.role} cannot open reports`} icon={<Lock className="h-8 w-8 text-muted" aria-hidden="true" />}>
        <p>Choose a role that may see reports. Roles here are a local simulation.</p>
      </EmptyState>
    );
  }
  return (
    <section className="space-y-5" aria-labelledby="reports-heading">
      <h2 id="reports-heading" className="text-xl font-semibold tracking-tight">
        {rp.page.title}
      </h2>
      <InsightsPanel rt={rt} widgets={widgets} showRange exportable columns={rp.page.columns ?? 2} />
      <EntityExports rt={rt} />
    </section>
  );
}

export function ApprovalsView({ rt, rp }: { rt: Rt; rp: ResolvedPage }) {
  const flows = useFlows(rt.data);
  const rows = rt.data.instances;
  const mine = rows.filter((r) => {
    const f = r.instance.version ? flows.get(flowKey(r.instance.version.id, r.workflowId)) : undefined;
    return f ? availableEvents(f, r.instance, rt.role).length > 0 : false;
  });
  const others = rows.filter((r) => r.instance.status === "active" && !mine.includes(r));
  const finished = rows.filter((r) => r.instance.status !== "active").sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5);
  const render = (r: (typeof rows)[number], withActions: boolean) => {
    const f = r.instance.version ? flows.get(flowKey(r.instance.version.id, r.workflowId)) : undefined;
    const entity = f?.entity;
    const rec = recordOf(r.instance);
    const label = entity && rec ? displayName(entity, { id: r.instance.recordId, entityId: entity.id, fields: rec, createdAt: r.createdAt }) : r.id;
    return (
      <li key={r.id} className="space-y-2 rounded-lg border border-border bg-surface p-4" data-testid="approval-item">
        <p className="font-semibold">
          <UntrustedText value={label} /> <span className="text-xs font-normal text-muted">{f?.workflow.name}</span>
        </p>
        {entity && rec ? (
          <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
            {entity.fields.filter((x) => !x.isPrimaryKey && x !== labelField(entity)).slice(0, 4).map((x) => (
              <div key={x.id} className="flex gap-2">
                <dt className="text-muted">{x.name}:</dt>
                <dd className="min-w-0 truncate">
                  <UntrustedText value={cellText(rt, x, { id: "", entityId: entity.id, fields: rec, createdAt: "" })} />
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
        {withActions ? <InstanceActions rt={rt} instance={r.instance} flow={f} /> : <p className="text-sm text-muted">At {f?.states.get(r.instance.state)?.label ?? r.instance.state}, waiting for {f?.states.get(r.instance.state)?.role ?? "someone"}.</p>}
      </li>
    );
  };
  return (
    <section className="space-y-5" aria-labelledby="appr-heading">
      <h2 id="appr-heading" className="text-xl font-semibold tracking-tight">
        {rp.page.title}
      </h2>
      {rows.length === 0 ? (
        <EmptyState title="No requests yet" icon={<ClipboardCheck className="h-8 w-8 text-muted" aria-hidden="true" />}>
          <p>Requests appear here when a record of an entity with a workflow is created in the published application.</p>
        </EmptyState>
      ) : (
        <>
          <div className="space-y-2">
            <h3 className="text-base font-semibold" data-testid="queue-heading">
              Waiting for {rt.role} ({mine.length})
            </h3>
            {mine.length === 0 ? <p className="text-sm text-muted" data-testid="queue-empty">Nothing is waiting for {rt.role}.</p> : null}
            <ul className="space-y-3" data-testid="approval-queue">
              {mine.map((r) => render(r, true))}
            </ul>
          </div>
          {others.length > 0 ? (
            <div className="space-y-2">
              <h3 className="text-base font-semibold">Waiting for someone else ({others.length})</h3>
              <ul className="space-y-3" data-testid="approval-others">
                {others.map((r) => render(r, false))}
              </ul>
            </div>
          ) : null}
          {finished.length > 0 ? (
            <div className="space-y-2">
              <h3 className="text-base font-semibold">Recently finished</h3>
              <ul className="space-y-1 text-sm" data-testid="approval-finished">
                {finished.map((r) => {
                  const f = r.instance.version ? flows.get(flowKey(r.instance.version.id, r.workflowId)) : undefined;
                  const rec = recordOf(r.instance);
                  return (
                    <li key={r.id} className="flex flex-wrap items-center gap-2">
                      <Badge tone={r.instance.status === "completed" ? "success" : r.instance.status === "rejected" ? "danger" : "neutral"}>{r.instance.status}</Badge>
                      <UntrustedText value={f?.entity && rec ? displayName(f.entity, { id: r.instance.recordId, entityId: f.entity.id, fields: rec, createdAt: r.createdAt }) : r.id} />
                      <span className="text-xs text-muted">{f?.states.get(r.instance.state)?.label}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

const PAGE = 20;

export function ActivityView({ rt, rp }: { rt: Rt; rp: ResolvedPage }) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const name = (id: string): string => {
    const rec = rt.data.records.find((r) => r.id === id);
    const entity = rec ? rt.doc.entities.find((e) => e.id === rec.entityId) : undefined;
    if (rec && entity) return `${entity.name}: ${displayName(entity, rec)}`;
    const inst = rt.data.instances.find((i) => i.id === id);
    return inst ? `Workflow instance of ${inst.instance.recordId.slice(0, 8)}` : id.slice(0, 40);
  };
  const all = useMemo(() => [...rt.data.audit].sort((a, b) => b.timestamp.localeCompare(a.timestamp) || b.id.localeCompare(a.id)), [rt.data.audit]);
  const needle = search.trim().toLowerCase();
  const list = needle === "" ? all : all.filter((a) => `${a.actionCode} ${a.actor} ${name(a.subjectId)}`.toLowerCase().includes(needle));
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const current = Math.min(page, pages);
  const shown = list.slice((current - 1) * PAGE, current * PAGE);
  return (
    <section className="space-y-4" aria-labelledby="act-heading">
      <h2 id="act-heading" className="text-xl font-semibold tracking-tight">
        {rp.page.title}
      </h2>
      <label className="block max-w-md space-y-1 text-xs font-medium">
        Search the activity history
        <Input type="search" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} data-testid="activity-search" />
      </label>
      {all.length === 0 ? (
        <EmptyState title="No activity yet" icon={<History className="h-8 w-8 text-muted" aria-hidden="true" />}>
          <p>Every change to a record and every workflow step is listed here.</p>
        </EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table caption="Activity history, newest first">
            <thead>
              <tr>
                <Th>When (UTC)</Th>
                <Th>What</Th>
                <Th>Who (role)</Th>
                <Th>Subject</Th>
              </tr>
            </thead>
            <tbody data-testid="activity-rows">
              {shown.map((a) => (
                <tr key={a.id} data-testid="activity-row">
                  <Td className="whitespace-nowrap text-xs text-muted">{a.timestamp.slice(0, 19).replace("T", " ")}</Td>
                  <Td className="font-mono text-xs">{a.actionCode}</Td>
                  <Td>{a.actor}</Td>
                  <Td>
                    <UntrustedText value={name(a.subjectId)} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
      {list.length > PAGE ? (
        <nav className="flex items-center gap-3" aria-label="Pages of activity">
          <Button size="sm" variant="secondary" disabled={current <= 1} onClick={() => setPage(current - 1)}>
            <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Newer
          </Button>
          <span className="text-sm">
            Page {current} of {pages}
          </span>
          <Button size="sm" variant="secondary" disabled={current >= pages} onClick={() => setPage(current + 1)}>
            Older <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        </nav>
      ) : null}
    </section>
  );
}
