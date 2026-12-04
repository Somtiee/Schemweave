"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { FlaskConical, Plus, Trash2 } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import { LoadingState } from "@/components/shared/StateViews";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field as FormField, Input, Select } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { ValidationList } from "@/components/modeling/IssueList";
import { describeFailure, useModeling, type Modeling } from "@/components/modeling/useModeling";
import { FlowCanvas, type Highlight } from "@/components/flow/FlowCanvas";
import { RecordForm } from "@/components/flow/RecordForm";
import { compileFlow, type CompiledFlow } from "@/core/flow/compile";
import { normalizeValue } from "@/core/flow/engine";
import { AUTO_EVENT, DATA_EVENTS } from "@/core/flow/kinds";
import { saveScenario } from "@/core/lab/scenarios";
import { compareRuns, exportRuns, simulate, SIMULATED_NOTICE, type SimulationRun } from "@/core/lab/simulate";
import type { SimulationScenario, WeaveSpecDocument, Workflow } from "@/core/weavespec/schema";
import { newId } from "@/core/weavespec/ids";
import { reportStorageError } from "@/lib/storage-errors";
import { listRecordsOf, saveSimulationResult } from "@/storage/repositories/flow";

/**
 * WeaveLab: hypothetical requests run through the draft workflow in memory. Nothing here writes an operational
 * record, a published version, a notification or a budget; the only writes are a saved scenario (in the draft) and
 * saved simulation results (in the simulation table).
 */

interface EventRow {
  key: string;
  name: string;
  actorRole: string;
  data: Record<string, string>;
}

interface Editor {
  id: string;
  name: string;
  now: string;
  submitRole: string;
  record: Record<string, string>;
  references: Record<string, Array<Record<string, string>>>;
  events: EventRow[];
  finalState: string;
  checks: Array<{ field: string; expected: string }>;
}

const today = () => new Date().toISOString().slice(0, 10);
const text = (v: unknown): string => (v === null || v === undefined ? "" : typeof v === "object" && "iso" in (v as object) ? String((v as { iso: unknown }).iso) : String(v));

function emptyEditor(flow: CompiledFlow | null): Editor {
  const trigger = flow?.workflow.states.find((s) => s.kind === "trigger");
  return { id: newId(), name: "New scenario", now: today(), submitRole: trigger?.role ?? "", record: {}, references: Object.fromEntries((flow?.links ?? []).map((l) => [l.entity.id, []])), events: [], finalState: "", checks: [] };
}

function toScenario(e: Editor, workflow: Workflow, flow: CompiledFlow | null): SimulationScenario {
  const entity = flow?.entity;
  const pk = (id: string) => flow?.links.find((l) => l.entity.id === id)?.entity.fields.find((f) => f.isPrimaryKey)?.name;
  return {
    id: e.id,
    name: e.name.trim().slice(0, 100) || "Scenario",
    workflowId: workflow.id,
    now: /^\d{4}-\d{2}-\d{2}$/.test(e.now) ? e.now : today(),
    initialRecords: Object.fromEntries(Object.entries(e.references).map(([id, rows]) => [id, rows.map((r, i) => ({ ...r, id: `ref-${i + 1}-${r[pk(id) ?? ""] ?? i}` }))])),
    events: [
      { name: "submit", actorRole: e.submitRole || "Requester", data: { ...e.record } },
      ...e.events.map((x) => ({ name: x.name, actorRole: x.actorRole, ...(DATA_EVENTS.has(x.name) && Object.keys(x.data).length > 0 ? { data: { ...x.data } } : {}) })),
    ],
    assertions: [
      ...(e.finalState ? [{ id: `${e.id}-final`, kind: "finalState" as const, expected: e.finalState }] : []),
      ...e.checks
        .filter((c) => c.field)
        .map((c, i) => {
          const f = entity?.fields.find((x) => x.name === c.field);
          return { id: `${e.id}-field-${i + 1}`, kind: "fieldValue" as const, field: c.field, expected: f ? normalizeValue(f, c.expected) : c.expected };
        }),
    ],
  };
}

function fromScenario(s: SimulationScenario, flow: CompiledFlow | null): Editor {
  const [first, ...rest] = s.events;
  const isSubmit = first?.name === "submit";
  const strings = (d: Record<string, unknown> | undefined) => Object.fromEntries(Object.entries(d ?? {}).map(([k, v]) => [k, text(v)]));
  return {
    id: s.id,
    name: s.name ?? s.id,
    now: s.now ?? today(),
    submitRole: isSubmit ? (first?.actorRole ?? "") : "",
    record: isSubmit ? strings(first?.data) : {},
    references: Object.fromEntries((flow?.links ?? []).map((l) => [l.entity.id, (s.initialRecords[l.entity.id] ?? []).map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== "id").map(([k, v]) => [k, text(v)])))])),
    events: (isSubmit ? rest : s.events).map((x, i) => ({ key: `${i}`, name: x.name, actorRole: x.actorRole ?? "", data: strings(x.data) })),
    finalState: String(s.assertions.find((a) => a.kind === "finalState")?.expected ?? ""),
    checks: s.assertions.filter((a) => a.kind === "fieldValue").map((a) => ({ field: a.field ?? "", expected: text(a.expected) })),
  };
}

function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function RunView({ run, flow, shown, workflow }: { run: SimulationRun; flow: CompiledFlow; shown: number; workflow: Workflow }) {
  const label = (id: string | null) => (id ? (flow.states.get(id)?.label ?? id) : "");
  const steps = run.steps.slice(0, shown);
  const history = [...run.creation, ...steps.flatMap((s) => s.log)];
  const current = steps.length > 0 ? (steps[steps.length - 1]?.stateAfter ?? null) : (run.creation[run.creation.length - 1]?.to ?? workflow.states.find((s) => s.isInitial)?.id ?? null);
  const highlight: Highlight = { current, visited: new Set([workflow.states.find((s) => s.isInitial)?.id ?? "", ...history.flatMap((h) => [h.from, h.to])]), taken: new Set(history.map((h) => h.transitionId)) };
  const ruleText = new Map(flow.doc.businessRules.map((r) => [r.id, r.expression]));
  const last = steps[steps.length - 1];
  return (
    <div className="space-y-4" data-testid="run-view">
      <FlowCanvas workflow={workflow} layout={{}} editable={false} selected={null} issues={new Map()} highlight={highlight} ruleText={ruleText} label={`Simulated path through ${workflow.name}`} />
      <p className="text-sm" data-testid="sim-path">
        Path: {[workflow.states.find((s) => s.isInitial)?.id ?? "", ...history.map((h) => h.to)].map(label).join(" → ")}
      </p>
      <Table caption="Simulated steps">
        <thead>
          <tr>
            <Th>Step</Th>
            <Th>Event</Th>
            <Th>Role</Th>
            <Th>Result</Th>
            <Th>State after</Th>
            <Th>Rules evaluated</Th>
            <Th>Log and records</Th>
          </tr>
        </thead>
        <tbody data-testid="sim-steps">
          {steps.map((s) => (
            <tr key={s.step} data-testid="sim-step" data-accepted={s.accepted ? "yes" : "no"}>
              <Td className="tabular-nums">{s.step}</Td>
              <Td className="font-mono text-xs">{s.event}</Td>
              <Td>{s.actorRole ?? ""}</Td>
              <Td>
                {s.accepted ? (
                  <Badge tone="success">accepted</Badge>
                ) : (
                  <span className="space-x-1">
                    <Badge tone="danger">{s.code}</Badge>
                    <span className="text-xs">
                      <UntrustedText value={s.message ?? ""} />
                    </span>
                  </span>
                )}
              </Td>
              <Td>{label(s.stateAfter)}</Td>
              <Td className="font-mono text-xs">
                {[...s.log.flatMap((h) => h.evaluations), ...s.evaluations]
                  .flatMap((e) => e.rules)
                  .map((r) => `${r.expression} = ${r.result === null ? r.code : String(r.result)}`)
                  .filter((x, i, all) => all.indexOf(x) === i)
                  .join("; ")}
              </Td>
              <Td className="text-xs">
                <details>
                  <summary className="cursor-pointer text-primary">Step {s.step}</summary>
                  <ul className="mt-1 space-y-0.5 font-mono" aria-label={`Action log of step ${s.step}`}>
                    {s.log.map((h, i) => (
                      <li key={i}>
                        {h.event}: {label(h.from)} → {label(h.to)} ({h.transitionId}){h.invokedActions.length > 0 ? `, actions ${h.invokedActions.join(", ")}` : ""}
                      </li>
                    ))}
                  </ul>
                  <ul className="mt-1 space-y-0.5 font-mono" aria-label={`Simulated records after step ${s.step}`}>
                    {Object.entries(s.records).flatMap(([entityId, rows]) =>
                      rows.map((r) => (
                        <li key={`${entityId}-${String(r.id)}`}>
                          {flow.doc.entities.find((e) => e.id === entityId)?.name ?? entityId}:{" "}
                          {Object.entries(r)
                            .filter(([k]) => k !== "id")
                            .map(([k, v]) => `${k}=${text(v)}`)
                            .join(", ")}
                        </li>
                      )),
                    )}
                  </ul>
                </details>
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
      {last ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <section aria-label="Simulated records" className="space-y-1 text-sm">
            <h4 className="font-semibold">Simulated records after step {last.step}</h4>
            {Object.entries(last.records).map(([entityId, rows]) => (
              <div key={entityId}>
                <p className="text-xs text-muted">{flow.doc.entities.find((e) => e.id === entityId)?.name ?? entityId}</p>
                <ul className="font-mono text-xs" data-testid="sim-records">
                  {rows.map((r) => (
                    <li key={String(r.id)}>
                      {Object.entries(r)
                        .filter(([k]) => k !== "id")
                        .map(([k, v]) => `${k}: ${text(v)}`)
                        .join(", ")}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
          <section aria-label="Simulated notifications" className="space-y-1 text-sm">
            <h4 className="font-semibold">Simulated notifications (not sent)</h4>
            {run.notifications.length === 0 ? <p className="text-xs text-muted">None.</p> : null}
            <ul className="text-xs" data-testid="sim-notifications">
              {steps.flatMap((s) => s.notifications).map((n, i) => (
                <li key={i}>
                  {n.role}: <UntrustedText value={n.message} />
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : null}
      {shown >= run.steps.length ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <section aria-label="Coverage" className="space-y-1 text-sm" data-testid="sim-coverage">
            <h4 className="font-semibold">Coverage</h4>
            <p>Visited: {run.coverage.visitedStates.map(label).join(", ")}</p>
            <p>
              Transitions taken: {run.coverage.takenTransitions.length} of {workflow.transitions.length}
            </p>
            <p>Unreachable states: {run.coverage.unreachableStates.length === 0 ? "none" : run.coverage.unreachableStates.map(label).join(", ")}</p>
            <p>
              Untaken transitions:{" "}
              {run.coverage.untakenTransitions.length === 0
                ? "none"
                : run.coverage.untakenTransitions
                    .map((id) => workflow.transitions.find((t) => t.id === id))
                    .map((t) => (t ? `${label(t.from)} → ${label(t.to)} (${t.event})` : ""))
                    .join("; ")}
            </p>
          </section>
          <section aria-label="Assertions" className="space-y-1 text-sm">
            <h4 className="font-semibold">Assertions</h4>
            {run.assertions.length === 0 ? <p className="text-xs text-muted">None.</p> : null}
            <ul data-testid="sim-assertions">
              {run.assertions.map((a) => (
                <li key={a.id} data-testid="sim-assertion" data-result={a.result}>
                  <Badge tone={a.result === "pass" ? "success" : a.result === "fail" ? "danger" : "neutral"}>{a.result}</Badge>{" "}
                  {a.kind === "finalState" ? `final state is ${label(String(a.expected))}` : `${a.field} is ${text(a.expected)}`}
                  {a.result === "fail" ? ` (actual: ${a.kind === "finalState" ? label(String(a.actual)) : text(a.actual)})` : ""}
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : null}
    </div>
  );
}

function Workbench({ m, doc, workflow }: { m: Modeling; doc: WeaveSpecDocument; workflow: Workflow }) {
  const compiled = useMemo(() => compileFlow(doc, workflow.id), [doc, workflow.id]);
  const flow = compiled.ok ? compiled.flow : null;
  const [editor, setEditor] = useState<Editor>(() => emptyEditor(flow));
  const [run, setRun] = useState<SimulationRun | null>(null);
  const [shown, setShown] = useState(0);
  const [message, setMessage] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [compare, setCompare] = useState<string[]>([]);
  const [override, setOverride] = useState("");
  const saved = doc.simulationScenarios.filter((s) => s.workflowId === workflow.id);
  const roles = doc.roles.map((r) => r.name);
  const events = [...new Set(workflow.transitions.map((t) => t.event).filter((e) => e !== AUTO_EVENT && e !== "submit"))];

  if (!flow) {
    return (
      <div className="space-y-3">
        <p className="text-sm" role="alert">
          This workflow has errors, so it cannot be simulated. Fix them in the designer first.
        </p>
        {!compiled.ok ? <ValidationList issues={compiled.issues} label="Issues that stop the simulation" /> : null}
        <Link href={`/workflow?workflow=${encodeURIComponent(workflow.id)}`} className="text-sm text-primary underline underline-offset-2">
          Open the workflow designer
        </Link>
      </div>
    );
  }

  const execute = (e: Editor, steps: "all" | number = "all") => {
    const r = simulate(doc, toScenario(e, workflow, flow));
    setRun(r);
    setShown(steps === "all" ? r.steps.length : Math.min(steps, r.steps.length));
    setErrors(r.issues.map((i) => `${i.code} at ${i.path}: ${i.message}`));
    return r;
  };
  const finalNode = run?.finalState ? flow.states.get(run.finalState) : undefined;
  const nextEvents = run && run.finalStatus === "active" && finalNode ? [...new Set(workflow.transitions.filter((t) => t.from === finalNode.id).map((t) => t.event))] : [];
  const append = (name: string) => {
    const role = override || finalNode?.role || editor.submitRole;
    const next: Editor = { ...editor, events: [...editor.events, { key: newId(), name, actorRole: role, data: name === "resubmit" ? { ...editor.record } : {} }] };
    setEditor(next);
    execute(next);
  };
  const setRows = (entityId: string, rows: Array<Record<string, string>>) => setEditor({ ...editor, references: { ...editor.references, [entityId]: rows } });
  const runs = compare.map((id) => saved.find((s) => s.id === id)).filter((s): s is SimulationScenario => s !== undefined).map((s) => simulate(doc, s));
  const comparison = runs.length === 2 && runs[0] && runs[1] ? compareRuns(runs[0], runs[1]) : null;

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-accent bg-accent-soft p-3 text-sm" role="note" data-testid="simulated-banner">
        <strong>Simulation.</strong> {SIMULATED_NOTICE} It runs the draft workflow, not a published version.
      </div>
      <p role="status" aria-live="polite" className="min-h-5 text-sm" data-testid="lab-message">
        {message}
      </p>

      <section className="space-y-4 rounded-lg border border-border bg-surface p-4" aria-labelledby="scenario-editor">
        <h3 id="scenario-editor" className="text-base font-semibold">
          Scenario
        </h3>
        <div className="grid gap-3 sm:grid-cols-3">
          <FormField label="Name">
            <Input value={editor.name} maxLength={100} onChange={(e) => setEditor({ ...editor, name: e.target.value })} data-testid="scenario-name" />
          </FormField>
          <FormField label="Simulated date (now)">
            <Input value={editor.now} onChange={(e) => setEditor({ ...editor, now: e.target.value })} data-testid="scenario-now" />
          </FormField>
          <FormField label="Submitted by (simulated role)">
            <Select value={editor.submitRole} onChange={(e) => setEditor({ ...editor, submitRole: e.target.value })} data-testid="scenario-submit-role">
              {roles.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </Select>
          </FormField>
        </div>
        {flow.entity ? (
          <div className="space-y-2">
            <h4 className="text-sm font-semibold">Hypothetical {flow.entity.name}</h4>
            <RecordForm entity={flow.entity} values={editor.record} onChange={(record) => setEditor({ ...editor, record })} idPrefix="sim" options={Object.fromEntries(flow.links.map((l) => [l.fieldName, (editor.references[l.entity.id] ?? []).map((r) => r[l.entity.fields.find((f) => f.isPrimaryKey)?.name ?? ""] ?? "").filter(Boolean)]))} />
          </div>
        ) : null}
        {flow.links.map((l) => (
          <div key={l.entity.id} className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-semibold">Simulated {l.entity.name} records</h4>
              <Button size="sm" variant="secondary" onClick={() => setRows(l.entity.id, [...(editor.references[l.entity.id] ?? []), {}])} data-testid="sim-add-reference">
                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add
              </Button>
              <Button
                size="sm"
                variant="ghost"
                data-testid="sim-copy-references"
                onClick={() =>
                  void (m.projectId ? listRecordsOf(m.projectId, l.entity.id) : Promise.resolve(null)).then((r) => {
                    if (r && r.ok) {
                      setRows(l.entity.id, r.value.map((row) => Object.fromEntries(Object.entries(row.fields).map(([k, v]) => [k, text(v)]))));
                      setMessage(`Copied ${r.value.length} ${l.entity.name} records into the simulation. Changes to them stay in the simulation.`);
                    } else if (r && !r.ok) reportStorageError(r.error);
                  })
                }
              >
                Copy the operational records
              </Button>
            </div>
            {(editor.references[l.entity.id] ?? []).map((row, i) => (
              <div key={i} className="flex flex-wrap items-end gap-2 rounded-md border border-border p-2">
                <RecordForm entity={l.entity} values={row} onChange={(v) => setRows(l.entity.id, (editor.references[l.entity.id] ?? []).map((x, k) => (k === i ? v : x)))} idPrefix={`sim-ref-${i}`} skipKey={false} />
                <Button size="sm" variant="ghost" aria-label={`Remove ${l.entity.name} ${i + 1}`} onClick={() => setRows(l.entity.id, (editor.references[l.entity.id] ?? []).filter((_, k) => k !== i))}>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </div>
            ))}
          </div>
        ))}
        <div className="space-y-2">
          <h4 className="text-sm font-semibold">Events after the submission</h4>
          <ol className="space-y-2" data-testid="sim-events">
            {editor.events.map((ev, i) => (
              <li key={ev.key} className="flex flex-wrap items-end gap-2" data-testid="sim-event">
                <span className="w-6 text-sm tabular-nums">{i + 2}.</span>
                <Select aria-label={`Event ${i + 2}`} value={ev.name} className="w-auto min-w-32" onChange={(e) => setEditor({ ...editor, events: editor.events.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)) })}>
                  {[...new Set([...events, ev.name])].map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </Select>
                <Select aria-label={`Role for event ${i + 2}`} value={ev.actorRole} className="w-auto min-w-32" onChange={(e) => setEditor({ ...editor, events: editor.events.map((x, k) => (k === i ? { ...x, actorRole: e.target.value } : x)) })}>
                  {[...new Set([...roles, ev.actorRole])].map((x) => (
                    <option key={x} value={x}>
                      {x}
                    </option>
                  ))}
                </Select>
                {DATA_EVENTS.has(ev.name) && flow.entity ? (
                  <Input aria-label={`Corrected values for event ${i + 2}`} className="w-60 font-mono text-xs" value={Object.entries(ev.data).map(([k, v]) => `${k}=${v}`).join("; ")} onChange={(e) => setEditor({ ...editor, events: editor.events.map((x, k) => (k === i ? { ...x, data: Object.fromEntries(e.target.value.split(";").map((p) => p.split("=")).filter((p) => p.length === 2 && p[0]?.trim()).map(([a, b]) => [String(a).trim(), String(b).trim()])) } : x)) })} />
                ) : null}
                <Button size="sm" variant="ghost" aria-label={`Remove event ${i + 2}`} onClick={() => setEditor({ ...editor, events: editor.events.filter((_, k) => k !== i) })}>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ol>
          <Button size="sm" variant="secondary" onClick={() => setEditor({ ...editor, events: [...editor.events, { key: newId(), name: events[0] ?? "approve", actorRole: roles[0] ?? "", data: {} }] })} data-testid="sim-add-event">
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add event
          </Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <FormField label="Expected final state (optional)">
            <Select value={editor.finalState} onChange={(e) => setEditor({ ...editor, finalState: e.target.value })} data-testid="sim-expect-state">
              <option value="">(no assertion)</option>
              {workflow.states.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </Select>
          </FormField>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => execute(editor)} data-testid="sim-run">
            Run
          </Button>
          <Button variant="secondary" onClick={() => (run ? setShown(Math.min(shown + 1, run.steps.length)) : execute(editor, 1))} data-testid="sim-step">
            Step
          </Button>
          <Button variant="secondary" onClick={() => setShown(0)} disabled={!run}>
            Back to the start
          </Button>
          <Button
            variant="secondary"
            data-testid="sim-save-scenario"
            onClick={() => {
              // Saving under a new name keeps the earlier scenario and saves this one beside it.
              const renamed = saved.some((s) => s.id === editor.id && (s.name ?? "") !== editor.name.trim());
              const current = renamed ? { ...editor, id: newId() } : editor;
              if (renamed) setEditor(current);
              const scenario = toScenario(current, workflow, flow);
              void m
                .apply((d) => {
                  const r = saveScenario(d, scenario);
                  return r.ok ? { ok: true, doc: r.doc, audit: { actionCode: "SCENARIO_SAVED", subjectId: scenario.id } } : { ok: false, issues: r.issues };
                }, { done: `Saved the scenario ${scenario.name}.` })
                .then((out) => {
                  setErrors(out.ok ? [] : out.reason === "REFUSED" ? out.issues.map((i) => `${i.code}: ${i.message}`) : [describeFailure(out)]);
                  if (out.ok) setMessage(`Saved the scenario ${scenario.name}. Saving it under another name keeps this one.`);
                });
            }}
          >
            Save scenario
          </Button>
          <Button
            variant="secondary"
            disabled={!run || !run.started || !m.projectId}
            data-testid="sim-save-results"
            onClick={() => {
              if (!run || !m.projectId) return;
              void saveSimulationResult(m.projectId, run).then((r) => {
                if (r.ok) setMessage(`Saved ${r.value} simulated records for this scenario in the simulation table.`);
                else reportStorageError(r.error);
              });
            }}
          >
            Save results
          </Button>
          <Button variant="secondary" disabled={!run} onClick={() => run && download(`simulation-${run.scenarioId}.json`, exportRuns([run]))} data-testid="sim-export">
            Export results
          </Button>
        </div>
        {errors.length > 0 ? (
          <ul role="alert" className="text-sm text-danger" data-testid="sim-errors">
            {errors.map((e, i) => (
              <li key={i}>
                <UntrustedText value={e} />
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {run && run.started ? (
        <section className="space-y-3" aria-labelledby="sim-result">
          <div className="flex flex-wrap items-center gap-2">
            <h3 id="sim-result" className="text-base font-semibold">
              Simulated result
            </h3>
            <Badge tone="accent">simulated</Badge>
            <Badge data-testid="sim-final">{finalNode?.label ?? run.finalState}</Badge>
            <Badge tone={run.finalStatus === "completed" ? "success" : run.finalStatus === "rejected" ? "danger" : "info"} data-testid="sim-status">
              {run.finalStatus}
            </Badge>
            <span className="text-sm text-muted">
              Showing {shown} of {run.steps.length} steps
            </span>
          </div>
          {run.stopped ? (
            <p role="alert" className="text-sm text-danger" data-testid="sim-stopped">
              Stopped at step {run.stopped.step}: {run.stopped.code} in transition {run.stopped.transitionId}. Assertions were not evaluated.
            </p>
          ) : null}
          {nextEvents.length > 0 && shown >= run.steps.length ? (
            <div className="flex flex-wrap items-end gap-2 rounded-md border border-border p-3" data-testid="sim-next">
              <span className="text-sm">
                Next at <strong>{finalNode?.label}</strong>
                {finalNode?.role ? ` (waits for ${finalNode.role})` : ""}:
              </span>
              <Select aria-label="Simulated role for the next event" value={override} className="w-auto min-w-36" onChange={(e) => setOverride(e.target.value)}>
                <option value="">{finalNode?.role ? `${finalNode.role} (the node's role)` : "(the submitting role)"}</option>
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </Select>
              {nextEvents.map((ev) => (
                <Button key={ev} size="sm" variant={ev === "reject" ? "danger" : "secondary"} onClick={() => append(ev)} data-testid={`sim-next-${ev}`}>
                  Simulate {ev}
                </Button>
              ))}
            </div>
          ) : null}
          <RunView run={run} flow={flow} shown={shown} workflow={workflow} />
        </section>
      ) : null}

      <section className="space-y-3" aria-labelledby="saved-scenarios">
        <h3 id="saved-scenarios" className="text-base font-semibold">
          Saved scenarios ({saved.length})
        </h3>
        {saved.length === 0 ? <p className="text-sm text-muted">No saved scenario for this workflow.</p> : null}
        <ul className="space-y-2" data-testid="scenario-list">
          {saved.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface px-3 py-2 text-sm" data-testid="saved-scenario">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={compare.includes(s.id)} onChange={(e) => setCompare(e.target.checked ? [...compare, s.id].slice(-2) : compare.filter((x) => x !== s.id))} aria-label={`Compare ${s.name ?? s.id}`} />
                <span className="font-medium">{s.name ?? s.id}</span>
              </label>
              <span className="text-xs text-muted">
                {s.events.length} events, {s.assertions.length} assertions
              </span>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  const e = fromScenario(s, flow);
                  setEditor(e);
                  execute(e);
                  setMessage(`Reran ${s.name ?? s.id}.`);
                }}
                data-testid="rerun-scenario"
              >
                Load and rerun
              </Button>
            </li>
          ))}
        </ul>
        {comparison && runs[0] && runs[1] ? (
          <div className="space-y-2" data-testid="comparison">
            <p className="text-sm">
              {comparison.sameOutcome ? "Both scenarios end the same way." : "The scenarios end differently."}
              {comparison.firstDifference ? ` They first differ at step ${comparison.firstDifference}.` : ""}
            </p>
            <Table caption="Scenario comparison">
              <thead>
                <tr>
                  <Th>Step</Th>
                  <Th>{runs[0].scenarioName}</Th>
                  <Th>{runs[1].scenarioName}</Th>
                </tr>
              </thead>
              <tbody>
                {comparison.rows.map((r) => (
                  <tr key={r.step} data-differs={r.differs ? "yes" : "no"}>
                    <Td className="tabular-nums">{r.step}</Td>
                    <Td>{r.a ? `${r.a.event} → ${flow.states.get(r.a.state)?.label ?? r.a.state}${r.a.accepted ? "" : " (refused)"}` : ""}</Td>
                    <Td>{r.b ? `${r.b.event} → ${flow.states.get(r.b.state)?.label ?? r.b.state}${r.b.accepted ? "" : " (refused)"}` : ""}</Td>
                  </tr>
                ))}
                <tr>
                  <Td>End</Td>
                  <Td>{flow.states.get(runs[0].finalState ?? "")?.label}</Td>
                  <Td>{flow.states.get(runs[1].finalState ?? "")?.label}</Td>
                </tr>
              </tbody>
            </Table>
            <Button size="sm" variant="secondary" onClick={() => download("simulation-comparison.json", exportRuns(runs))}>
              Export both runs
            </Button>
          </div>
        ) : null}
      </section>
    </div>
  );
}

export function LabWorkbench() {
  const m = useModeling();
  const [chosen, setChosen] = useState<string | null>(null);
  const doc = m.doc;
  if (m.loading || !doc) return <LoadingState />;
  const workflow = doc.workflows.find((w) => w.id === chosen) ?? doc.workflows[0];
  if (!workflow) {
    return (
      <EmptyState title="No workflow to simulate" icon={<FlaskConical className="h-8 w-8 text-muted" aria-hidden="true" />}>
        <p>Create or generate a workflow first.</p>
        <p>
          <Link href="/workflow" className="text-primary underline underline-offset-2">
            Open the workflow designer
          </Link>
        </p>
      </EmptyState>
    );
  }
  return (
    <div className="space-y-4" data-testid="lab">
      <FormField label="Workflow" className="max-w-sm">
        <Select value={workflow.id} onChange={(e) => setChosen(e.target.value)} data-testid="lab-workflow">
          {doc.workflows.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </Select>
      </FormField>
      <Workbench key={workflow.id} m={m} doc={doc} workflow={workflow} />
    </div>
  );
}
