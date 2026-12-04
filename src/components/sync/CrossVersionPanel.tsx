"use client";
import { useMemo, useState } from "react";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { linksOf } from "@/core/flow/analyze";
import { exportRuns, SIMULATED_NOTICE } from "@/core/lab/simulate";
import { crossSimulate, type CrossResult } from "@/core/sync/crossSim";
import type { ImpactData } from "@/core/sync/impact";
import type { WeaveSpecDocument } from "@/core/weavespec/schema";
import { downloadText } from "@/lib/download";

export interface CompareSource {
  id: string;
  label: string;
  doc: WeaveSpecDocument;
}

const plain = (v: unknown): unknown => (v !== null && typeof v === "object" && "iso" in (v as object) ? (v as { iso: string }).iso : v);

function Approvals({ steps, empty }: { steps: Array<{ label: string; role: string | null }>; empty: string }) {
  if (steps.length === 0) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <ol className="list-inside list-decimal space-y-0.5 text-sm" data-testid="approvals">
      {steps.map((s, i) => (
        <li key={i}>
          <UntrustedText value={s.label} />
          {s.role ? <span className="text-muted"> ({s.role})</span> : null}
        </li>
      ))}
    </ol>
  );
}

function Side({ title, testId, outcome, approvals, stopped, issues }: { title: string; testId: string; outcome: string; approvals: Array<{ label: string; role: string | null }>; stopped: string | null; issues: string[] }) {
  return (
    <div className="space-y-2 rounded-lg border border-border bg-surface p-4" data-testid={testId}>
      <h4 className="text-sm font-semibold"><UntrustedText value={title} /></h4>
      <p className="text-sm">Outcome: <strong data-testid="xv-outcome">{outcome}</strong></p>
      <p className="text-sm">Approvals needed: <strong data-testid="xv-approval-count">{approvals.length}</strong></p>
      <Approvals steps={approvals} empty="No approval step was passed." />
      {stopped ? <p className="text-xs text-muted" data-testid="xv-stopped">Stopped: <UntrustedText value={stopped} /></p> : null}
      {issues.map((m, i) => <p key={i} role="alert" className="text-xs text-danger"><UntrustedText value={m} /></p>)}
    </div>
  );
}

/**
 * Runs one hypothetical request through two configurations with the real engine and lays the traces side by side.
 * It reads the two documents it is given and nothing else: it writes nothing, so it cannot change a record, an
 * instance, a notification or a version.
 */
export function CrossVersionPanel({ sources, data, defaultA, defaultB, compact = false }: { sources: CompareSource[]; data: ImpactData; defaultA?: string; defaultB?: string; compact?: boolean }) {
  const [aId, setAId] = useState(defaultA ?? sources[0]?.id ?? "");
  const [bId, setBId] = useState(defaultB ?? sources[1]?.id ?? sources[0]?.id ?? "");
  const a = sources.find((s) => s.id === aId) ?? sources[0];
  const b = sources.find((s) => s.id === bId) ?? sources[0];
  const workflows = useMemo(() => (a?.doc.workflows ?? []).filter((w) => w.entityId !== undefined), [a]);
  const [workflowId, setWorkflowId] = useState("");
  const wf = workflows.find((w) => w.id === workflowId) ?? workflows[0];
  const entity = wf ? a?.doc.entities.find((e) => e.id === wf.entityId) : undefined;
  const links = useMemo(() => (a && entity ? linksOf(a.doc, entity) : []), [a, entity]);
  const [values, setValues] = useState<Record<string, string>>({});
  const prefill = useMemo(() => {
    const out: Record<string, Array<Record<string, unknown>>> = {};
    for (const l of links) out[l.entity.name] = data.records.filter((r) => r.entityId === l.entity.id).map((r) => Object.fromEntries(Object.entries(r.fields).map(([k, v]) => [k, plain(v)])));
    return JSON.stringify(out, null, 2);
  }, [links, data.records]);
  const [linkedText, setLinkedText] = useState<string | null>(null);
  const [decision, setDecision] = useState<"approve" | "reject">("approve");
  const [now, setNow] = useState("2026-01-01");
  const [problem, setProblem] = useState("");
  const [result, setResult] = useState<CrossResult | null>(null);

  if (sources.length === 0 || !a || !b) return <p className="text-sm text-muted">There is nothing to compare yet.</p>;
  if (workflows.length === 0 || !wf || !entity) {
    return (
      <p className="text-sm text-muted" data-testid="xv-no-workflow">
        The configuration &ldquo;{a.label}&rdquo; has no workflow that handles a record, so there is no request to run. Design one in the workflow builder first.
      </p>
    );
  }
  const run = () => {
    setProblem("");
    let linked: Record<string, Array<Record<string, unknown>>> = {};
    try {
      const parsed: unknown = JSON.parse(linkedText ?? prefill);
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
      for (const [name, list] of Object.entries(parsed as Record<string, unknown>)) {
        const target = links.find((l) => l.entity.name === name);
        if (!target || !Array.isArray(list)) throw new Error(`"${name}" is not an entity this workflow links to`);
        linked[target.entity.id] = list as Array<Record<string, unknown>>;
      }
    } catch (e) {
      setProblem(`The linked records are not valid: ${(e as Error).message}.`);
      linked = {};
      return;
    }
    const clean = Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim() !== ""));
    setResult(crossSimulate(a.doc, b.doc, { workflowId: wf.id, values: clean, linked, now, decision }));
  };
  const rows = result?.comparison.rows ?? [];
  const lab = (r: CrossResult, side: "a" | "b", id: string) => (side === "a" ? r.labelA(id) : r.labelB(id));
  return (
    <div className="space-y-5" data-testid="cross-version">
      <p className="rounded-md border border-border bg-surface-2 p-3 text-sm" role="note" data-testid="xv-isolation">
        {SIMULATED_NOTICE} The two configurations are only read. The same request is walked through each one by its own rules, so each decides which approvals it needs.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="First configuration">
          <Select value={a.id} onChange={(e) => { setAId(e.target.value); setResult(null); }} data-testid="xv-source-a">
            {sources.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </Select>
        </Field>
        <Field label="Second configuration">
          <Select value={b.id} onChange={(e) => { setBId(e.target.value); setResult(null); }} data-testid="xv-source-b">
            {sources.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </Select>
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Workflow">
          <Select value={wf.id} onChange={(e) => { setWorkflowId(e.target.value); setResult(null); }} data-testid="xv-workflow">
            {workflows.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </Select>
        </Field>
        <Field label="What the approvers do">
          <Select value={decision} onChange={(e) => setDecision(e.target.value as "approve" | "reject")} data-testid="xv-decision">
            <option value="approve">Approve at every step</option>
            <option value="reject">Reject at the first approval step</option>
          </Select>
        </Field>
        <Field label="Today (the date the rules read)">
          <Input type="date" value={now} onChange={(e) => setNow(e.target.value)} data-testid="xv-date" />
        </Field>
      </div>
      <fieldset className="space-y-2 rounded-lg border border-border p-3">
        <legend className="px-1 text-sm font-medium">The hypothetical {entity.name} record</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {entity.fields.map((f) => (
            <Field key={f.id} label={f.name} hint={f.fieldType}>
              <Input value={values[f.name] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))} data-testid={`xv-field-${f.name}`} />
            </Field>
          ))}
        </div>
      </fieldset>
      {links.length > 0 ? (
        <Field label="Linked records the rules read (JSON, by entity name)" hint="Filled from this project's records. Editing it changes only this simulation.">
          <textarea className="block min-h-28 w-full rounded-md border border-border-strong bg-surface p-2 font-mono text-xs" value={linkedText ?? prefill} onChange={(e) => setLinkedText(e.target.value)} data-testid="xv-linked" spellCheck={false} />
        </Field>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={run} data-testid="xv-run">Run the request on both</Button>
        {result ? <Button variant="secondary" onClick={() => downloadText("cross-version-simulation.json", exportRuns([result.a.run, result.b.run]))} data-testid="xv-export">Download the traces (simulated)</Button> : null}
        {problem ? <span role="alert" className="text-sm text-danger">{problem}</span> : null}
      </div>
      {result ? (
        <section aria-labelledby="xv-result" className="space-y-4" data-testid="xv-result">
          <h3 id="xv-result" className="text-base font-semibold">Result</h3>
          <p className="flex flex-wrap items-center gap-2 text-sm" role="status">
            {result.changed ? <TriangleAlert className="h-4 w-4 text-warning" aria-hidden="true" /> : <CircleCheck className="h-4 w-4 text-success" aria-hidden="true" />}
            <span data-testid="xv-verdict">
              {result.changed
                ? `The outcome differs: ${result.approvalsA.length} approval${result.approvalsA.length === 1 ? "" : "s"} against ${result.approvalsB.length}.`
                : "Both configurations treat this request the same way."}
            </span>
            {result.changed ? <Badge tone="warning">changed</Badge> : <Badge tone="success">same</Badge>}
          </p>
          {result.issues.map((i, k) => <p key={k} role="alert" className="text-sm text-danger">{i.message}</p>)}
          <div className="grid gap-3 md:grid-cols-2">
            <Side title={a.label} testId="xv-side-a" outcome={result.outcomeA} approvals={result.approvalsA} stopped={result.a.stoppedBecause} issues={result.a.run.issues.map((i) => i.message)} />
            <Side title={b.label} testId="xv-side-b" outcome={result.outcomeB} approvals={result.approvalsB} stopped={result.b.stoppedBecause} issues={result.b.run.issues.map((i) => i.message)} />
          </div>
          {result.ruleDifferences.length > 0 ? (
            <div className="space-y-2">
              <h4 className="text-sm font-semibold">Rules that read differently</h4>
              <Table caption="Rules that were evaluated differently in the two configurations">
                <thead><tr><Th>Rule in the first</Th><Th>Result</Th><Th>Rule in the second</Th><Th>Result</Th></tr></thead>
                <tbody data-testid="xv-rule-differences">
                  {result.ruleDifferences.map((d) => (
                    <tr key={d.ruleId}>
                      <Td className="font-mono text-xs"><UntrustedText value={d.expressionA ?? "(not evaluated)"} /></Td>
                      <Td>{String(d.resultA)}</Td>
                      <Td className="font-mono text-xs"><UntrustedText value={d.expressionB ?? "(not evaluated)"} /></Td>
                      <Td>{String(d.resultB)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          ) : null}
          {!compact ? (
            <div className="space-y-2">
              <h4 className="text-sm font-semibold">Execution traces, step by step</h4>
              <Table caption="The two execution traces side by side">
                <thead><tr><Th>Step</Th><Th>First: event and result</Th><Th>Second: event and result</Th></tr></thead>
                <tbody data-testid="xv-trace">
                  {rows.map((r) => (
                    <tr key={r.step} data-differs={r.differs ? "yes" : "no"} className={r.differs ? "bg-surface-2" : ""}>
                      <Td className="tabular-nums">{r.step}{r.differs ? <span className="sr-only"> (differs)</span> : null}</Td>
                      <Td>{r.a ? <><UntrustedText value={r.a.event} /> {r.a.accepted ? `to ${lab(result, "a", r.a.state)}` : "(refused)"}</> : <span className="text-muted">(no step)</span>}</Td>
                      <Td>{r.b ? <><UntrustedText value={r.b.event} /> {r.b.accepted ? `to ${lab(result, "b", r.b.state)}` : "(refused)"}</> : <span className="text-muted">(no step)</span>}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
