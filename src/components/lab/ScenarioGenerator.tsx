"use client";
import { useCallback, useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { useModeling } from "@/components/modeling/useModeling";
import { useWorkspace } from "@/components/workspace/WorkspaceProvider";
import { valueToText } from "@/core/app/records";
import { sourceRows } from "@/core/demo/seed";
import type { Value } from "@/core/expression/evaluator";
import { generateScenarios, regenerate, MAX_GENERATED, type GeneratedKind, type GeneratedScenario, type SourceRow } from "@/core/lab/generate";
import { saveScenario } from "@/core/lab/scenarios";
import { compareRuns, exportRuns, simulate, SIMULATED_NOTICE, type SimulationRun } from "@/core/lab/simulate";
import type { FusionDocument } from "@/core/fusion/types";
import { downloadText } from "@/lib/download";
import { useAsyncValue } from "@/lib/useAsyncValue";
import { loadImpactData } from "@/storage/repositories/sync";

const KINDS: Array<{ id: GeneratedKind; label: string }> = [
  { id: "record", label: "One per record" },
  { id: "boundary", label: "Rule thresholds" },
  { id: "missing", label: "Missing fields" },
  { id: "invalid", label: "Invalid values" },
  { id: "budget", label: "Insufficient budget" },
  { id: "decision", label: "Approval and rejection" },
];

const plain = (fields: Record<string, unknown>) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, valueToText(v as Value)]));

/**
 * Generates hypothetical scenarios from records the project already has. Every run is a simulation of the draft: it
 * reads the records and writes none of them. Saving keeps the scenario in the draft, never its results.
 */
export function ScenarioGenerator() {
  const m = useModeling();
  const { version } = useWorkspace();
  const doc = m.doc;
  const workflows = useMemo(() => (doc?.workflows ?? []).filter((w) => w.entityId), [doc]);
  const [workflowId, setWorkflowId] = useState("");
  const workflow = workflows.find((w) => w.id === workflowId) ?? workflows[0];
  const entity = workflow ? doc?.entities.find((e) => e.id === workflow.entityId) : undefined;
  const [dataset, setDataset] = useState<"records" | "document">("records");
  const [picked, setPicked] = useState<string[]>([]);
  const [sample, setSample] = useState(3);
  const [kinds, setKinds] = useState<GeneratedKind[]>(KINDS.map((k) => k.id));
  const [list, setList] = useState<GeneratedScenario[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [runs, setRuns] = useState<Record<string, SimulationRun>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [draftDecision, setDraftDecision] = useState<"approve" | "reject">("approve");
  const [compare, setCompare] = useState<string[]>([]);
  const [message, setMessage] = useState("");

  const loader = useCallback(async () => {
    if (!m.projectId) return { records: [] as Array<{ id: string; entityId: string; fields: Record<string, unknown> }> };
    const r = await loadImpactData(m.projectId);
    return { records: r.ok ? (r.value.records as Array<{ id: string; entityId: string; fields: Record<string, unknown> }>) : [] };
  }, [m.projectId]);
  const data = useAsyncValue(loader, version);
  const records = useMemo(() => data.value?.records ?? [], [data.value]);

  const rows = useMemo<SourceRow[]>(() => {
    if (!entity) return [];
    if (dataset === "records") {
      const key = entity.fields.find((f) => f.isPrimaryKey);
      return records.filter((r) => r.entityId === entity.id).map((r) => ({ id: r.id, label: `record ${valueToText((r.fields[key?.name ?? ""] ?? r.id) as Value)}`, values: plain(r.fields) }));
    }
    const sources = m.sources.filter((s) => s.document).map((s) => ({ revisionId: s.revisionId, document: s.document as FusionDocument }));
    const file = m.sources.find((s) => s.revisionId === entity.sourceReferences[0]?.documentRevisionId)?.fileName ?? "the document";
    return sourceRows(entity, sources, { includeDocumentTables: true }).map((r) => ({ id: `${r.revisionId}|${r.location}`, label: `${file} row ${r.row}`, values: r.values }));
  }, [entity, dataset, records, m.sources]);

  // Records of every entity the workflow's record links to, as the budget and reference rules read them.
  const linked = useMemo(() => {
    const out: Record<string, Array<Record<string, unknown>>> = {};
    for (const f of entity?.fields ?? []) {
      const target = f.foreignKey?.entityId;
      if (target && !out[target]) out[target] = records.filter((r) => r.entityId === target).map((r) => plain(r.fields));
    }
    return out;
  }, [entity, records]);

  if (!doc || workflows.length === 0 || !workflow || !entity) {
    return <p className="text-sm text-muted" data-testid="gen-unavailable">Generation needs a workflow that carries a record. Design one in the workflow builder first.</p>;
  }

  const generate = () => {
    const out = generateScenarios(doc, { workflowId: workflow.id, rows, selectedIds: picked, sample, linked, kinds });
    setList(out.scenarios);
    setNotes([...out.notes, ...(out.truncated ? [`Only the first ${MAX_GENERATED} scenarios are kept.`] : [])]);
    setRuns({});
    setCompare([]);
    setEditing(null);
    setMessage(`Generated ${out.scenarios.length} scenario${out.scenarios.length === 1 ? "" : "s"} from ${rows.length === 0 ? "no record" : `${picked.length > 0 ? picked.length : Math.min(sample, rows.length)} of ${rows.length} ${dataset === "records" ? "stored records" : "document rows"}`}.`);
  };
  const run = (g: GeneratedScenario) => setRuns((r) => ({ ...r, [g.scenario.id]: simulate(doc, g.scenario) }));
  const runAll = () => setRuns(Object.fromEntries(list.map((g) => [g.scenario.id, simulate(doc, g.scenario)])));
  const label = (id: string | null) => workflow.states.find((s) => s.id === id)?.label ?? id ?? "(not started)";
  const startEdit = (g: GeneratedScenario) => {
    setEditing(g.scenario.id);
    setDraftValues(Object.fromEntries(entity.fields.map((f) => [f.name, String(g.values[f.name] ?? "")])));
    setDraftDecision(g.decision);
  };
  const applyEdit = (g: GeneratedScenario) => {
    const next = regenerate(doc, g, Object.fromEntries(Object.entries(draftValues).filter(([, v]) => v !== "")), draftDecision, linked);
    setList((l) => l.map((x) => (x.scenario.id === g.scenario.id ? next : x)));
    setRuns((r) => ({ ...r, [next.scenario.id]: simulate(doc, next.scenario) }));
    setEditing(null);
  };
  const save = async (g: GeneratedScenario) => {
    const out = await m.apply((d) => {
      const r = saveScenario(d, g.scenario);
      return r.ok ? { ok: true, doc: r.doc, audit: { actionCode: "SCENARIO_SAVED", subjectId: g.scenario.id } } : { ok: false, issues: r.issues };
    }, { done: `Saved the scenario ${g.scenario.name ?? ""}. Run it again any time from the saved scenarios above.` });
    setMessage(out.ok ? `Saved "${g.scenario.name ?? ""}" with the draft.` : m.message);
  };
  const pair = compare.map((id) => runs[id]).filter((r): r is SimulationRun => !!r);
  const comparison = pair.length === 2 ? compareRuns(pair[0] as SimulationRun, pair[1] as SimulationRun) : null;

  return (
    <section aria-labelledby="gen-h" className="space-y-4 rounded-lg border border-border p-4" data-testid="scenario-generator">
      <div className="flex items-center gap-2">
        <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
        <h2 id="gen-h" className="text-lg font-semibold tracking-tight">Generate scenarios from records</h2>
      </div>
      <p className="text-sm text-muted">Builds hypothetical requests from the records you already have and from the approved rules: one per record, values around each rule threshold, missing and invalid fields, a request over its linked budget, and an approved and a rejected request. {SIMULATED_NOTICE}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Workflow">
          <Select value={workflow.id} onChange={(e) => { setWorkflowId(e.target.value); setPicked([]); setList([]); }} data-testid="gen-workflow">
            {workflows.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </Select>
        </Field>
        <Field label="Read requests from">
          <Select value={dataset} onChange={(e) => { setDataset(e.target.value as "records" | "document"); setPicked([]); }} data-testid="gen-dataset">
            <option value="records">Stored {entity.name} records</option>
            <option value="document">Example rows in the imported document</option>
          </Select>
        </Field>
        <Field label="Sample size when none is ticked" hint="Chosen by a fixed hash, so the same records are picked every time.">
          <Input type="number" min={1} max={10} value={sample} onChange={(e) => setSample(Math.max(1, Math.min(10, Number(e.target.value) || 1)))} data-testid="gen-sample" />
        </Field>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted" data-testid="gen-no-rows">{dataset === "records" ? `There is no stored ${entity.name} record yet. Read the example rows of the document instead, or create records in the application.` : "The entity was not built from a table, so there are no rows to read."} Threshold, decision and invalid-value cases are still generated.</p>
      ) : (
        <fieldset className="max-h-48 overflow-y-auto rounded-md border border-border p-2">
          <legend className="px-1 text-sm font-medium">Records ({rows.length}); tick to choose them</legend>
          {rows.slice(0, 100).map((r) => (
            <label key={r.id} className="flex min-h-8 items-center gap-2 text-sm">
              <input type="checkbox" checked={picked.includes(r.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, r.id] : p.filter((x) => x !== r.id)))} data-testid="gen-row" />
              <UntrustedText value={r.label} />
            </label>
          ))}
        </fieldset>
      )}
      <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
        <legend className="text-sm font-medium">Kinds of scenario</legend>
        {KINDS.map((k) => (
          <label key={k.id} className="flex min-h-8 items-center gap-2 text-sm">
            <input type="checkbox" className="h-6 w-6" checked={kinds.includes(k.id)} onChange={(e) => setKinds((c) => (e.target.checked ? [...c, k.id] : c.filter((x) => x !== k.id)))} data-testid={`gen-kind-${k.id}`} />
            {k.label}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button onClick={generate} disabled={kinds.length === 0} data-testid="gen-run">Generate scenarios</Button>
        {list.length > 0 ? <Button variant="secondary" onClick={runAll} data-testid="gen-run-all">Run all</Button> : null}
        {Object.keys(runs).length > 0 ? <Button variant="secondary" onClick={() => downloadText("generated-scenarios.json", exportRuns(list.map((g) => runs[g.scenario.id]).filter((r): r is SimulationRun => !!r)))} data-testid="gen-export">Download the results (simulated)</Button> : null}
      </div>
      <p role="status" aria-live="polite" className="min-h-5 text-sm" data-testid="gen-message">{message}</p>
      {notes.length > 0 ? <ul className="text-xs text-muted" data-testid="gen-notes">{notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
      {list.length > 0 ? (
        <ul className="space-y-2" data-testid="gen-list">
          {list.map((g) => {
            const r = runs[g.scenario.id];
            return (
              <li key={g.scenario.id} className="space-y-2 rounded-md border border-border bg-surface p-3 text-sm" data-testid="gen-item" data-kind={g.kind}>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge>{KINDS.find((k) => k.id === g.kind)?.label}</Badge>
                  <strong><UntrustedText value={g.scenario.name ?? ""} /></strong>
                  {g.source ? <span className="text-xs text-muted" data-testid="gen-source">from <UntrustedText value={g.source.label} /></span> : null}
                  <label className="ml-auto flex items-center gap-1 text-xs">
                    <input type="checkbox" checked={compare.includes(g.scenario.id)} disabled={!r} onChange={(e) => setCompare((c) => (e.target.checked ? [...c, g.scenario.id].slice(-2) : c.filter((x) => x !== g.scenario.id)))} data-testid="gen-compare" />
                    Compare
                  </label>
                </div>
                <p className="text-xs text-muted"><UntrustedText value={g.rationale} /></p>
                <p className="break-words font-mono text-xs"><UntrustedText value={Object.entries(g.values).map(([k, v]) => `${k}=${String(v)}`).join(", ")} /> · {g.decision}</p>
                {r ? (
                  <p data-testid="gen-result" data-status={r.finalStatus}>
                    Result (simulated): <strong>{r.started ? `${r.finalStatus} at ${label(r.finalState)}` : "refused before it started"}</strong>
                    {!r.started && r.issues[0] ? <span className="text-xs text-muted"> ({r.issues[0].code}: <UntrustedText value={r.issues[0].message} />)</span> : null}
                    {r.started ? <span className="text-xs text-muted"> after {r.steps.length} step{r.steps.length === 1 ? "" : "s"}</span> : null}
                  </p>
                ) : null}
                {editing === g.scenario.id ? (
                  <div className="space-y-2 rounded-md bg-surface-2 p-2" data-testid="gen-editor">
                    <div className="grid gap-2 sm:grid-cols-3">
                      {entity.fields.map((f) => (
                        <Field key={f.id} label={f.name} hint={f.fieldType}>
                          <Input value={draftValues[f.name] ?? ""} onChange={(e) => setDraftValues((v) => ({ ...v, [f.name]: e.target.value }))} data-testid={`gen-field-${f.name}`} />
                        </Field>
                      ))}
                      <Field label="Approvers">
                        <Select value={draftDecision} onChange={(e) => setDraftDecision(e.target.value as "approve" | "reject")}>
                          <option value="approve">approve at every step</option>
                          <option value="reject">reject at the first step</option>
                        </Select>
                      </Field>
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => applyEdit(g)} data-testid="gen-apply">Rerun with these values</Button>
                      <Button size="sm" variant="secondary" onClick={() => setEditing(null)}>Cancel</Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" onClick={() => run(g)} data-testid="gen-item-run">{r ? "Run again" : "Run"}</Button>
                    <Button size="sm" variant="ghost" onClick={() => startEdit(g)} data-testid="gen-edit">Edit the inputs</Button>
                    <Button size="sm" variant="ghost" onClick={() => void save(g)} data-testid="gen-save">Save the scenario</Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
      {comparison ? (
        <div className="space-y-2" data-testid="gen-comparison">
          <h3 className="text-base font-semibold">Comparison of the two ticked runs</h3>
          <div className="max-w-full overflow-x-auto">
            <Table caption="Step by step, the two simulated runs">
              <thead><tr><Th>Step</Th><Th>First</Th><Th>Second</Th></tr></thead>
              <tbody>
                {comparison.rows.map((row, i) => (
                  <tr key={i} data-differs={row.differs ? "yes" : "no"}>
                    <Td className="tabular-nums">{i + 1}</Td>
                    <Td><UntrustedText value={row.a ? `${row.a.event} → ${label(row.a.state)}${row.a.accepted ? "" : " (refused)"}` : "—"} /></Td>
                    <Td><UntrustedText value={row.b ? `${row.b.event} → ${label(row.b.state)}${row.b.accepted ? "" : " (refused)"}` : "—"} /></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        </div>
      ) : null}
    </section>
  );
}
