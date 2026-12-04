"use client";
import { useCallback, useMemo, useState } from "react";
import { Bell } from "lucide-react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field as FormField, Input, Select } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { ValidationList } from "@/components/modeling/IssueList";
import type { Modeling } from "@/components/modeling/useModeling";
import type { CompiledFlow } from "@/core/flow/compile";
import { availableEvents, notificationsOf, recordOf, type Instance } from "@/core/flow/engine";
import { sameRole } from "@/core/flow/kinds";
import { newId } from "@/core/weavespec/ids";
import type { ValidationIssue } from "@/core/weavespec/validate";
import { reportStorageError } from "@/lib/storage-errors";
import { useAsyncValue } from "@/lib/useAsyncValue";
import { addReferenceRecord, listRecordsOf, listRunnableVersions, listWorkflowInstances, loadPinnedFlow, publishDraft, startWorkflowInstance, submitWorkflowEvent, type RunnableVersion, type RuntimeOutcome } from "@/storage/repositories/flow";
import type { OperationalRecordRow, WorkflowInstanceRow } from "@/storage/db";
import { RecordForm } from "./RecordForm";

/**
 * Publishing and running a workflow. Instances run on a published version, never on the draft, and keep that version
 * for their whole life. The acting role is chosen here, in this browser: it is a local simulation of who is acting,
 * not a sign-in, and anyone with access to this browser can choose any role.
 */

interface Loaded {
  versions: RunnableVersion[];
  instances: WorkflowInstanceRow[];
  flows: Map<string, CompiledFlow>;
  references: Map<string, OperationalRecordRow[]>;
}

const STATUS_TONE = { active: "info", completed: "success", rejected: "danger", ended: "neutral" } as const;

function describe(out: Exclude<RuntimeOutcome, { ok: true }>): string[] {
  if (out.reason === "REJECTED") return [`${out.code}: ${out.message}`, ...out.details.filter((d) => d !== out.message)];
  return [out.message];
}

function Publish({ projectId, onPublished }: { projectId: string; onPublished: () => void }) {
  const [summary, setSummary] = useState("");
  const [issues, setIssues] = useState<ValidationIssue[]>([]);
  const [message, setMessage] = useState("");
  return (
    <section className="space-y-3 rounded-lg border border-border bg-surface p-4" aria-labelledby="flow-publish">
      <h3 id="flow-publish" className="text-base font-semibold">
        Publish the draft
      </h3>
      <p className="text-sm text-muted">Publishing runs the validator and every WeaveGuard analyzer. Any error blocks it. Published versions are stored only in this browser and are not synchronized.</p>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void publishDraft(projectId, summary).then((out) => {
            if (out.ok) {
              setIssues([]);
              setSummary("");
              setMessage(`Published version ${out.version.versionNumber}.`);
              onPublished();
            } else {
              if (out.reason === "STORAGE") reportStorageError(out.error);
              setIssues(out.reason === "STORAGE" ? [] : out.issues);
              setMessage(out.message);
            }
          });
        }}
      >
        <FormField label="Change summary" className="min-w-64 flex-1">
          <Input value={summary} maxLength={600} onChange={(e) => setSummary(e.target.value)} placeholder="What changed in this version" data-testid="publish-summary" />
        </FormField>
        <Button type="submit" data-testid="publish">
          Publish
        </Button>
      </form>
      <p role="status" aria-live="polite" className="min-h-5 text-sm" data-testid="publish-message">
        {message}
      </p>
      {issues.length > 0 ? <ValidationList issues={issues} label="Issues blocking publication" /> : null}
    </section>
  );
}

export function FlowRunner({ m, workflowId }: { m: Modeling; workflowId: string }) {
  const projectId = m.projectId;
  const [tick, setTick] = useState(0);
  const [role, setRole] = useState("");
  const [versionId, setVersionId] = useState("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [refValues, setRefValues] = useState<Record<string, string>>({});
  const [openId, setOpenId] = useState<string | null>(null);
  const [resubmit, setResubmit] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const loader = useCallback(async (): Promise<Loaded> => {
    const empty: Loaded = { versions: [], instances: [], flows: new Map(), references: new Map() };
    if (!projectId) return empty;
    const [versions, instances] = await Promise.all([listRunnableVersions(projectId), listWorkflowInstances(projectId)]);
    if (!versions.ok) reportStorageError(versions.error);
    if (!instances.ok) reportStorageError(instances.error);
    const vs = versions.ok ? versions.value.filter((v) => v.workflows.some((w) => w.id === workflowId)) : [];
    const flows = new Map<string, CompiledFlow>();
    for (const v of vs) {
      if (!v.workflows.find((w) => w.id === workflowId)?.executable) continue;
      const f = await loadPinnedFlow(v.id, workflowId);
      if (f.ok) flows.set(v.id, f.flow);
    }
    const references = new Map<string, OperationalRecordRow[]>();
    const latest = vs.find((v) => flows.has(v.id));
    for (const link of latest ? (flows.get(latest.id)?.links ?? []) : []) {
      const r = await listRecordsOf(projectId, link.entity.id);
      references.set(link.entity.id, r.ok ? r.value : []);
    }
    return { versions: vs, instances: instances.ok ? instances.value.filter((i) => i.workflowId === workflowId) : [], flows, references };
  }, [projectId, workflowId]);
  const loaded = useAsyncValue(loader, tick);
  const data = loaded.value;
  const reload = () => setTick((t) => t + 1);

  const runnable = useMemo(() => (data?.versions ?? []).filter((v) => data?.flows.has(v.id)), [data]);
  const chosenVersion = runnable.find((v) => v.id === versionId) ?? runnable[0];
  const flow = chosenVersion ? data?.flows.get(chosenVersion.id) : undefined;
  const roles = flow?.doc.roles ?? m.doc?.roles ?? [];
  const actingRole = role || roles[0]?.name || "";

  if (!projectId) return null;
  if (!loaded.loaded || !data) return <p className="text-sm text-muted">Loading versions and instances.</p>;

  const blocked = data.versions.filter((v) => !data.flows.has(v.id));
  const submitStart = async () => {
    if (!chosenVersion || !flow) return;
    setBusy(true);
    const out = await startWorkflowInstance(projectId, { versionId: chosenVersion.id, workflowId, actorRole: actingRole, data: values, eventId: newId() });
    setBusy(false);
    if (out.ok) {
      setErrors([]);
      setValues({});
      setOpenId(out.instance.id);
      setMessage(`Started an instance on version ${chosenVersion.versionNumber}. It is now at ${flow.states.get(out.instance.state)?.label ?? out.instance.state}.`);
      reload();
    } else {
      if (out.reason === "STORAGE") reportStorageError(out.error);
      setErrors(describe(out));
    }
  };
  const send = async (instance: Instance, name: string) => {
    setBusy(true);
    const eventData = name === "resubmit" ? { data: resubmit } : {};
    const out = await submitWorkflowEvent(projectId, instance.id, { eventId: newId(), name, actorRole: actingRole, ...eventData });
    setBusy(false);
    if (out.ok) {
      setErrors([]);
      const f = instance.version ? data.flows.get(instance.version.id) : undefined;
      setMessage(`${name} accepted. The instance is now at ${f?.states.get(out.instance.state)?.label ?? out.instance.state} (${out.instance.status}).`);
      reload();
    } else {
      if (out.reason === "STORAGE") reportStorageError(out.error);
      setErrors(describe(out));
    }
  };

  const open = data.instances.find((i) => i.id === openId);
  const openFlow = open?.instance.version ? data.flows.get(open.instance.version.id) : undefined;
  const inbox = data.instances.flatMap((row) => notificationsOf(row.instance).filter((n) => sameRole(n.role, actingRole)).map((n) => ({ ...n, instanceId: row.id })));
  const waiting = data.instances.filter((row) => {
    const f = row.instance.version ? data.flows.get(row.instance.version.id) : undefined;
    return f ? availableEvents(f, row.instance, actingRole).length > 0 : false;
  });

  return (
    <div className="space-y-5" data-testid="flow-runner">
      <Publish projectId={projectId} onPublished={reload} />

      <section className="space-y-2 rounded-lg border border-warning bg-surface p-4" aria-labelledby="acting-role">
        <h3 id="acting-role" className="text-base font-semibold">
          Acting as
        </h3>
        <Select value={actingRole} onChange={(e) => setRole(e.target.value)} aria-label="Acting role" className="max-w-xs" data-testid="acting-role">
          {roles.map((r) => (
            <option key={r.id} value={r.name}>
              {r.name}
            </option>
          ))}
        </Select>
        <p className="text-xs text-muted" data-testid="role-notice">
          This is a local role selection in this browser, not a sign-in. It checks that each step is taken by the role the workflow names, but anyone using this browser can choose any role, so it is not secure multi-user authorization.
        </p>
      </section>

      <p role="status" aria-live="polite" className="min-h-5 text-sm" data-testid="runner-message">
        {message}
      </p>
      {errors.length > 0 ? (
        <ul role="alert" className="space-y-1 text-sm text-danger" data-testid="runner-errors">
          {errors.map((e, i) => (
            <li key={i}>
              <UntrustedText value={e} />
            </li>
          ))}
        </ul>
      ) : null}

      {runnable.length === 0 ? (
        <p className="text-sm text-muted" data-testid="no-runnable-version">
          No published version can run this workflow yet. Publish the draft once the workflow has no errors.
          {blocked.length > 0 ? ` ${blocked.length} published version${blocked.length === 1 ? " has" : "s have"} errors in this workflow and cannot run.` : ""}
        </p>
      ) : (
        <>
          {flow && flow.links.length > 0 ? (
            <section className="space-y-3 rounded-lg border border-border bg-surface p-4" aria-labelledby="reference-records">
              <h3 id="reference-records" className="text-base font-semibold">
                Linked records
              </h3>
              {flow.links.map((link) => {
                const rows = data.references.get(link.entity.id) ?? [];
                return (
                  <div key={link.entity.id} className="space-y-2">
                    <p className="text-sm text-muted">
                      Operational {link.entity.name} records that a request links to through {link.fieldName}. Approvals can change them, for example by reserving a budget.
                    </p>
                    <Table caption={`${link.entity.name} records`}>
                      <thead>
                        <tr>
                          {link.entity.fields.map((f) => (
                            <Th key={f.id}>{f.name}</Th>
                          ))}
                        </tr>
                      </thead>
                      <tbody data-testid="reference-rows">
                        {rows.map((r) => (
                          <tr key={r.id} data-testid="reference-row">
                            {link.entity.fields.map((f) => (
                              <Td key={f.id} className="font-mono text-xs">
                                {String((r.fields[f.name] as { iso?: string } | null)?.iso ?? r.fields[f.name] ?? "")}
                              </Td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </Table>
                    <form
                      className="space-y-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void addReferenceRecord(projectId, link.entity, refValues).then((out) => {
                          if (out.ok) {
                            setRefValues({});
                            setErrors([]);
                            setMessage(`Added a ${link.entity.name} record.`);
                            reload();
                          } else setErrors(out.reason === "INVALID" ? out.issues : [out.message]);
                        });
                      }}
                    >
                      <RecordForm entity={link.entity} values={refValues} onChange={setRefValues} idPrefix="reference" skipKey={false} />
                      <Button type="submit" size="sm" variant="secondary" data-testid="add-reference">
                        Add {link.entity.name}
                      </Button>
                    </form>
                  </div>
                );
              })}
            </section>
          ) : null}

          {flow?.entity ? (
            <section className="space-y-3 rounded-lg border border-border bg-surface p-4" aria-labelledby="start-instance">
              <h3 id="start-instance" className="text-base font-semibold">
                Submit a new {flow.entity.name}
              </h3>
              <FormField label="Published version" className="max-w-xs">
                <Select value={chosenVersion?.id ?? ""} onChange={(e) => setVersionId(e.target.value)} data-testid="run-version">
                  {runnable.map((v) => (
                    <option key={v.id} value={v.id}>
                      Version {v.versionNumber}: {v.changeSummary.slice(0, 60)}
                    </option>
                  ))}
                </Select>
              </FormField>
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void submitStart();
                }}
              >
                <RecordForm
                  entity={flow.entity}
                  values={values}
                  onChange={setValues}
                  idPrefix="start"
                  options={Object.fromEntries(flow.links.map((l) => [l.fieldName, (data.references.get(l.entity.id) ?? []).map((r) => String(r.fields[l.entity.fields.find((f) => f.isPrimaryKey)?.name ?? ""] ?? ""))]))}
                />
                <Button type="submit" disabled={busy} data-testid="start-instance">
                  Submit as {actingRole || "(no role)"}
                </Button>
              </form>
            </section>
          ) : null}
        </>
      )}

      <section className="space-y-2" aria-labelledby="inbox">
        <h3 id="inbox" className="flex items-center gap-2 text-base font-semibold">
          <Bell className="h-4 w-4" aria-hidden="true" /> In-app notifications for {actingRole || "(no role)"}
        </h3>
        <p className="text-xs text-muted">Kept in this application only. Nothing is sent by email or any other channel.</p>
        {inbox.length === 0 ? <p className="text-sm text-muted" data-testid="inbox-empty">No notifications.</p> : null}
        <ul className="space-y-1" data-testid="inbox">
          {inbox.map((n, i) => (
            <li key={i} className="text-sm" data-testid="notification">
              <UntrustedText value={n.message} />
            </li>
          ))}
        </ul>
        <p className="text-sm" data-testid="waiting-count">
          {waiting.length} instance{waiting.length === 1 ? "" : "s"} waiting for {actingRole || "(no role)"}.
        </p>
      </section>

      <section className="space-y-2" aria-labelledby="instances">
        <h3 id="instances" className="text-base font-semibold">
          Instances ({data.instances.length})
        </h3>
        {data.instances.length === 0 ? <p className="text-sm text-muted">No instance yet.</p> : null}
        <ul className="space-y-2" data-testid="instance-list">
          {data.instances.map((row) => {
            const f = row.instance.version ? data.flows.get(row.instance.version.id) : undefined;
            const rec = recordOf(row.instance);
            const amount = f?.entity?.fields.find((x) => ["decimal", "currency", "integer"].includes(x.fieldType));
            return (
              <li key={row.id} className={`rounded-lg border bg-surface p-3 text-sm ${openId === row.id ? "border-primary" : "border-border"}`} data-testid="instance" data-status={row.instance.status}>
                <button type="button" className="flex w-full flex-wrap items-center gap-2 text-left" onClick={() => setOpenId(openId === row.id ? null : row.id)} aria-expanded={openId === row.id}>
                  <Badge tone={STATUS_TONE[row.instance.status]}>{row.instance.status}</Badge>
                  <span className="font-medium" data-testid="instance-state">
                    {f?.states.get(row.instance.state)?.label ?? row.instance.state}
                  </span>
                  {amount && rec ? (
                    <span className="font-mono text-xs" data-testid="instance-amount">
                      {amount.name} {String(rec[amount.name] ?? "")}
                    </span>
                  ) : null}
                  <span className="text-xs text-muted">version {row.instance.version?.number ?? "?"}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {open && openFlow ? (
        <section className="space-y-3 rounded-lg border border-primary bg-surface p-4" aria-labelledby="instance-detail" data-testid="instance-detail">
          <h3 id="instance-detail" className="text-base font-semibold">
            {openFlow.states.get(open.instance.state)?.label} ({open.instance.status}), version {open.instance.version?.number}
          </h3>
          {(() => {
            const events = availableEvents(openFlow, open.instance, actingRole);
            const node = openFlow.states.get(open.instance.state);
            if (open.instance.status !== "active") return <p className="text-sm text-muted">This instance has finished and accepts no event.</p>;
            if (events.length === 0) return <p className="text-sm text-muted" data-testid="not-your-turn">This step waits for {node?.role ?? "another role"}. Choose that role above to act.</p>;
            return (
              <div className="space-y-2">
                {events.includes("resubmit") && openFlow.entity ? <RecordForm entity={openFlow.entity} values={resubmit} onChange={setResubmit} idPrefix="resubmit" /> : null}
                <div className="flex flex-wrap gap-2" data-testid="instance-actions">
                  {events.map((ev) => (
                    <Button key={ev} size="sm" variant={ev === "reject" || ev === "withdraw" ? "danger" : ev === "return" ? "secondary" : "primary"} disabled={busy} onClick={() => void send(open.instance, ev)} data-testid={`event-${ev}`}>
                      {ev.charAt(0).toUpperCase() + ev.slice(1)}
                    </Button>
                  ))}
                </div>
              </div>
            );
          })()}
          <Table caption="Transition history">
            <thead>
              <tr>
                <Th>#</Th>
                <Th>Event</Th>
                <Th>Role</Th>
                <Th>From</Th>
                <Th>To</Th>
                <Th>Rules evaluated</Th>
              </tr>
            </thead>
            <tbody data-testid="history">
              {open.instance.history.map((h) => {
                const ev = h.evaluations.find((e) => e.transitionId === h.transitionId);
                return (
                  <tr key={`${h.seq}-${h.transitionId}`} data-testid="history-row">
                    <Td className="tabular-nums">{h.seq}</Td>
                    <Td className="font-mono text-xs">{h.automatic ? "auto" : h.event}</Td>
                    <Td>{h.actorRole ?? ""}</Td>
                    <Td>{openFlow.states.get(h.from)?.label ?? h.from}</Td>
                    <Td>{openFlow.states.get(h.to)?.label ?? h.to}</Td>
                    <Td className="font-mono text-xs">{ev?.rules.map((r) => `${r.expression} = ${r.result === null ? r.code : String(r.result)}`).join("; ")}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
          {openFlow.entity ? (
            <p className="text-sm">
              Record:{" "}
              <span className="font-mono text-xs" data-testid="instance-record">
                {openFlow.entity.fields.map((f) => `${f.name}: ${String((recordOf(open.instance)?.[f.name] as { iso?: string } | null)?.iso ?? recordOf(open.instance)?.[f.name] ?? "")}`).join(", ")}
              </span>
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
