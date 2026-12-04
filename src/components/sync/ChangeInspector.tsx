"use client";
import { useMemo, useState } from "react";
import { CircleAlert, CircleCheck, ShieldAlert, TriangleAlert } from "lucide-react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, Td, Th } from "@/components/ui/table";
import { CODES } from "@/core/registry/codes";
import { affectedConfiguration, type Classification, type ImpactItem, type Resolution } from "@/core/sync/impact";
import { previewMigration } from "@/core/sync/migration";
import { diffSpecs } from "@/core/sync/specDiff";
import { evaluateProposal, tryBuildProposal, type RevisionProposal } from "@/core/sync/proposal";
import type { RuleChange } from "@/core/sync/ruleChanges";
import type { SchemaChange } from "@/core/sync/schemaChanges";
import { adoptRevision, dismissRevision, type SyncDocument } from "@/storage/repositories/sync";
import { reportStorageError } from "@/lib/storage-errors";
import { CrossVersionPanel } from "./CrossVersionPanel";
import { DiffView, Segments, SpecChangeList } from "./DiffView";
import type { SyncState } from "./useSync";

const CLASS_LABEL: Record<Classification, string> = { none: "No change", additive: "Additive", compatible: "Compatible", potentiallyBreaking: "Potentially breaking", unsupported: "Unsupported" };
const CLASS_TONE: Record<Classification, "neutral" | "success" | "info" | "warning" | "danger"> = { none: "neutral", additive: "success", compatible: "info", potentiallyBreaking: "warning", unsupported: "danger" };
const KIND_LABEL: Record<RuleChange["kind"], string> = { changed: "Rule changed", added: "New rule", removed: "Rule gone", sourceChanged: "Statement behind a hand-written rule changed", unchanged: "Unchanged" };

interface RuleState {
  accept: boolean;
  ack: boolean;
}

function Affects({ lines }: { lines: Array<[string, string]> }) {
  const shown = lines.filter(([, v]) => v !== "");
  if (shown.length === 0) return null;
  return (
    <dl className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-[auto,1fr]" data-testid="affects">
      {shown.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="font-medium text-muted">{k}</dt>
          <dd className="min-w-0"><UntrustedText value={v} /></dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The review of one revised document: what the sources say now, which rules and schema parts that changes, which
 * workflow steps and application settings it reaches, what it would do to the data that exists, and the approval that
 * is the only thing that writes anything.
 */
export function ChangeInspector({ s, doc, onDone }: { s: SyncState; doc: SyncDocument; onDone: (message?: string) => void }) {
  const base = s.m.doc;
  const oldSrc = s.m.sources.find((x) => x.revisionId === doc.adoptedRevisionId);
  const newSrc = s.m.sources.find((x) => x.revisionId === doc.latestRevisionId);
  const [now] = useState(() => new Date().toISOString());
  const [rules, setRules] = useState<Record<string, RuleState>>({});
  const [schema, setSchema] = useState<Record<string, boolean>>({});
  const [resolutions, setResolutions] = useState<Record<string, Resolution>>({});
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [issues, setIssues] = useState<Array<{ code: string; message: string; path?: string }>>([]);

  const built = useMemo(() => {
    if (!base || !oldSrc?.document || !newSrc?.document) return null;
    return tryBuildProposal({ base, importedDocumentId: doc.importedDocumentId, oldSide: { revisionId: oldSrc.revisionId, fileName: oldSrc.fileName, document: oldSrc.document }, newSide: { revisionId: newSrc.revisionId, fileName: newSrc.fileName, document: newSrc.document }, now });
  }, [base, oldSrc, newSrc, doc.importedDocumentId, now]);

  const proposal: RevisionProposal | null = built?.ok ? built.proposal : null;
  const decisions = useMemo(() => ({ rules: Object.fromEntries(Object.entries(rules).map(([id, r]) => [id, { accept: r.accept, acknowledgeCritical: r.ack }])), schema }), [rules, schema]);
  const data = useMemo(() => ({ ...s.data, today: now.slice(0, 10) }), [s.data, now]);
  const evaluation = useMemo(() => (base && proposal ? evaluateProposal(base, proposal, decisions, resolutions, data, { actor: "user", now }) : null), [base, proposal, decisions, resolutions, data, now]);

  if (!base) return null;
  if (!proposal || !evaluation || !oldSrc || !newSrc) {
    const failure = built && !built.ok ? built.issue : null;
    return (
      <div className="space-y-3 rounded-lg border border-border bg-surface p-4" data-testid="inspector-unavailable">
        <p className="text-sm" role="alert">The stored content of one of the two revisions of <UntrustedText value={doc.fileName} /> could not be read, so they cannot be compared ({failure?.code ?? CODES.REVISION_DIFF_FAILED}){failure ? `: ${failure.message}` : ""}. The revision stays stored, no change is proposed and the model has not been changed.</p>
        <Button variant="secondary" onClick={() => void dismissRevision(s.projectId as string, doc.importedDocumentId, doc.latestRevisionId).then((r) => { if (!r.ok) reportStorageError(r.error); s.reload(); onDone("Revision reviewed without changes."); })} data-testid="dismiss-revision">Mark the revision as reviewed without changes</Button>
      </div>
    );
  }
  const impact = evaluation.impact;
  const changed = proposal.rules.filter((c) => c.kind !== "unchanged");
  const unchanged = proposal.rules.filter((c) => c.kind === "unchanged");
  const schemaChanges = proposal.schema;
  const accepted = Object.values(rules).filter((r) => r.accept).length + Object.values(schema).filter(Boolean).length;
  const preview = previewMigration(impact.migration, data.records);
  const blockers = impact.blocking.length + impact.newErrors.length;
  const modelDiff = diffSpecs(base, evaluation.proposed.doc).changes;

  const setRule = (id: string, patch: Partial<RuleState>) => setRules((r) => ({ ...r, [id]: { ...(r[id] ?? { accept: false, ack: false }), ...patch } }));
  const affected = (c: RuleChange) => (c.oldRule ? affectedConfiguration(base, { ruleIds: [c.oldRule.id] }, data) : null);

  const apply = async () => {
    if (!s.projectId) return;
    setBusy(true);
    setError("");
    setIssues([]);
    const out = await adoptRevision(s.projectId, {
      importedDocumentId: doc.importedDocumentId,
      revisionId: proposal.newRevisionId,
      compute: (current, live) => {
        const ev = evaluateProposal(current, proposal, decisions, resolutions, live, { actor: "user", now });
        if (!ev.impact.canApply) return { ok: false, issues: [{ code: CODES.MIGRATION_BLOCKED, message: `${ev.impact.blocking.length + ev.impact.newErrors.length} item${ev.impact.blocking.length + ev.impact.newErrors.length === 1 ? "" : "s"} still block this change, so nothing was applied.` }] };
        return {
          ok: true,
          doc: ev.proposed.doc,
          plan: ev.impact.migration,
          audits: ev.proposed.items.map((i) => ({ actionCode: i.accepted ? CODES.CANDIDATE_CHANGE_APPROVED : CODES.CANDIDATE_CHANGE_REJECTED, subjectId: i.subjectId })),
        };
      },
    }, { actor: "user", now: new Date().toISOString() });
    setBusy(false);
    if (out.ok) {
      const message = `Revision adopted. ${accepted} change${accepted === 1 ? "" : "s"} applied to the draft${out.recordsChanged > 0 ? `, ${out.recordsChanged} record${out.recordsChanged === 1 ? "" : "s"} migrated` : ", no record changed"}. The active application is unchanged until you publish a version.`;
      setConfirming(false);
      s.reload();
      onDone(message);
    } else {
      if (out.reason === "STORAGE") reportStorageError(out.error);
      setError(out.message);
      if (out.reason === "REFUSED" || out.reason === "VALIDATION") setIssues(out.issues);
    }
  };
  const dismiss = async () => {
    if (!s.projectId) return;
    setBusy(true);
    const out = await dismissRevision(s.projectId, doc.importedDocumentId, proposal.newRevisionId);
    setBusy(false);
    if (!out.ok) return reportStorageError(out.error);
    s.reload();
    onDone("Revision reviewed. The model keeps its current content and the revision stays stored.");
  };

  const resolutionControls = (item: ImpactItem) => {
    if (item.resolutions.length === 0) return null;
    const cur = resolutions[item.id];
    const set = (r: Resolution | null) => setResolutions((prev) => { const next = { ...prev }; if (r) next[item.id] = r; else delete next[item.id]; return next; });
    const problem = impact.resolutionProblems[item.id];
    return (
      <fieldset className="space-y-2 text-sm" data-testid="resolution">
        <legend className="text-xs font-semibold uppercase tracking-wide text-muted">Resolve this</legend>
        {item.resolutions.includes("backfill") ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2">
              <input type="radio" name={`res-${item.id}`} checked={cur?.kind === "backfill"} onChange={() => set({ kind: "backfill", value: item.suggestedValue ?? "" })} data-testid="resolve-backfill-radio" />
              Fill the empty values with
            </label>
            <Input className="max-w-48" aria-label="Value to fill in" value={cur?.kind === "backfill" ? cur.value : ""} disabled={cur?.kind !== "backfill"} onChange={(e) => set({ kind: "backfill", value: e.target.value })} data-testid="resolve-backfill" />
          </div>
        ) : null}
        {item.resolutions.includes("migrate") ? (
          <label className="flex items-center gap-2">
            <input type="radio" name={`res-${item.id}`} checked={cur?.kind === "migrate"} onChange={() => set({ kind: "migrate" })} data-testid="resolve-migrate" />
            Move the existing values to the new name
          </label>
        ) : null}
        {item.resolutions.includes("acknowledge") ? (
          <label className="flex items-center gap-2">
            <input type="radio" name={`res-${item.id}`} checked={cur?.kind === "acknowledge"} onChange={() => set({ kind: "acknowledge" })} data-testid="resolve-acknowledge" />
            I understand this and want to go ahead
          </label>
        ) : null}
        {problem ? <p role="alert" className="text-xs text-danger">{problem}</p> : null}
      </fieldset>
    );
  };

  return (
    <div className="space-y-6" data-testid="change-inspector">
      <div className="space-y-2">
        <h2 className="text-lg font-semibold tracking-tight">Changes from <UntrustedText value={doc.fileName} /></h2>
        <p className="text-sm text-muted" data-testid="inspector-summary">
          Revision {doc.revisions.findIndex((r) => r.id === doc.adoptedRevisionId) + 1} (in the model) against revision {doc.revisions.findIndex((r) => r.id === doc.latestRevisionId) + 1} (stored, not yet reviewed). Reading this page changes nothing.
        </p>
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <Badge tone={CLASS_TONE[impact.classification]} data-testid="impact-class" data-class={impact.classification}>{CLASS_LABEL[impact.classification]}</Badge>
          <span>{changed.length} rule change{changed.length === 1 ? "" : "s"}, {schemaChanges.filter((c) => !c.informational).length} schema change{schemaChanges.filter((c) => !c.informational).length === 1 ? "" : "s"} proposed, {accepted} selected.</span>
        </p>
      </div>

      <DiffView diff={proposal.diff} oldLabel={`${oldSrc.fileName} revision ${doc.revisions.findIndex((r) => r.id === doc.adoptedRevisionId) + 1}`} newLabel={`${newSrc.fileName} revision ${doc.revisions.findIndex((r) => r.id === doc.latestRevisionId) + 1}`} />

      <section aria-labelledby="pc-heading" className="space-y-3">
        <h3 id="pc-heading" className="text-base font-semibold">Proposed changes to the model</h3>
        {changed.length === 0 && schemaChanges.length === 0 ? <p className="text-sm text-muted" data-testid="no-proposed">The revision changes no rule and no schema. Adopting it only moves the source references.</p> : null}
        {proposal.queueCount > 0 ? <p className="text-sm text-muted">{proposal.queueCount} statement{proposal.queueCount === 1 ? "" : "s"} in the revision read like rules but match no pattern. They are in the rule review queue.</p> : null}
        <ul className="space-y-3">
          {changed.map((c) => {
            const st = rules[c.id] ?? { accept: false, ack: false };
            const a = affected(c);
            const ruleId = c.oldRule?.id ?? c.newRule?.id ?? c.id;
            return (
              <li key={c.id} className="space-y-3 rounded-lg border border-border bg-surface p-4" data-testid="rule-change" data-kind={c.kind} data-rule={ruleId}>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={c.kind === "changed" ? "warning" : c.kind === "added" ? "success" : "neutral"}>{KIND_LABEL[c.kind]}</Badge>
                  {c.critical ? <Badge tone="danger">critical</Badge> : null}
                  {c.confidence === "needs-confirmation" ? <Badge tone="warning">pairing is a guess</Badge> : null}
                  <Badge tone="neutral" data-testid="awaiting">{(rules[c.id]?.accept ?? false) ? "approved by you, not yet applied" : "awaiting your approval"}</Badge>
                </div>
                <p className="text-sm" data-testid="rule-summary"><UntrustedText value={c.summary} /></p>
                {c.segments ? (
                  <div className="grid gap-3 md:grid-cols-2">
                    <div><p className="text-xs text-muted">Original statement</p><Segments segments={c.segments} side="old" /></div>
                    <div><p className="text-xs text-muted">Revised statement</p><Segments segments={c.segments} side="new" /></div>
                  </div>
                ) : (
                  <p className="text-sm"><UntrustedText value={c.newText || c.oldText} /></p>
                )}
                {c.expressionFrom || c.expressionTo ? (
                  <p className="font-mono text-xs" data-testid="rule-expression">
                    {c.expressionFrom ? <span>{c.expressionFrom}</span> : null}
                    {c.expressionFrom && c.expressionTo ? <span className="text-muted"> becomes </span> : null}
                    {c.expressionTo ? <span>{c.expressionTo}</span> : null}
                  </p>
                ) : null}
                {a ? (
                  <Affects
                    lines={[
                      ["Workflow steps decided by it", a.workflowNodes.map((n) => `${n.workflowName}: ${n.stateLabel}${n.role ? ` (${n.role})` : ""}`).join("; ")],
                      ["Application", [...a.dashboards, ...a.pages].slice(0, 6).join(", ")],
                      ["Running requests", a.runningRequests > 0 ? `${a.runningRequests} (they stay on the version they started with)` : ""],
                    ]}
                  />
                ) : null}
                {c.kind === "sourceChanged" && c.newLocation === undefined ? (
                  <p className="text-sm text-muted">Nothing in the revision matches this statement, so the rule stays as it is and needs your attention in the rule review.</p>
                ) : (
                  <div className="space-y-2">
                    <label className="flex items-center gap-2 text-sm font-medium">
                      <input type="checkbox" checked={st.accept} onChange={(e) => setRule(c.id, { accept: e.target.checked })} data-testid="accept-rule" />
                      {c.kind === "sourceChanged" ? "The rule still holds: move it to the revised statement" : c.kind === "removed" ? "Reject the rule" : c.kind === "added" ? "Add it as a candidate" : "Apply this change to the rule"}
                    </label>
                    {c.critical && st.accept && (c.kind === "changed" || c.kind === "added") ? (
                      <label className="flex items-start gap-2 rounded-md border border-border bg-surface-2 p-2 text-sm">
                        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
                        <input type="checkbox" className="mt-1" checked={st.ack} onChange={(e) => setRule(c.id, { ack: e.target.checked })} data-testid="ack-critical" />
                        <span>I have read what this critical rule now enforces. Without this, an approved rule returns to candidate and workflows that use it stop being executable.</span>
                      </label>
                    ) : null}
                  </div>
                )}
              </li>
            );
          })}
          {schemaChanges.map((c) => (
            <SchemaItem key={c.id} c={c} checked={schema[c.id] === true} onChange={(v) => setSchema((p) => ({ ...p, [c.id]: v }))} />
          ))}
        </ul>
        {unchanged.length > 0 ? (
          <details className="text-sm" data-testid="unchanged-rules">
            <summary className="cursor-pointer text-primary">{unchanged.length} rule{unchanged.length === 1 ? "" : "s"} keep their status; their source reference moves to the new revision</summary>
            <ul className="mt-2 list-inside list-disc text-muted">
              {unchanged.map((c) => <li key={c.id}><span className="font-mono text-xs">{c.oldRule?.expression}</span></li>)}
            </ul>
          </details>
        ) : null}
        {proposal.keptCustomisations.length > 0 ? <ul className="list-inside list-disc text-xs text-muted" aria-label="Kept as you changed them">{proposal.keptCustomisations.map((k) => <li key={k}>{k}</li>)}</ul> : null}
      </section>

      <section aria-labelledby="md-heading" className="space-y-2" data-testid="model-diff-section">
        <h3 id="md-heading" className="text-base font-semibold">What the selection changes in the model</h3>
        <p className="text-sm text-muted">Entities, fields, rules, workflow steps and routes, and application settings, compared by identifier. Source references that only move to the new revision are not listed.</p>
        <SpecChangeList changes={modelDiff} testId="model-diff" />
      </section>

      <section aria-labelledby="im-heading" className="space-y-3" data-testid="impact-section">
        <h3 id="im-heading" className="text-base font-semibold">Impact on what exists</h3>
        <p className="text-sm text-muted">
          {data.records.length} record{data.records.length === 1 ? "" : "s"} and {data.instances.filter((i) => i.status === "active").length} running request{data.instances.filter((i) => i.status === "active").length === 1 ? "" : "s"} are checked against the result. Records are never deleted. Running requests stay on the version they started with.
        </p>
        {impact.items.length === 0 ? <p className="text-sm" data-testid="no-impact">Nothing in the selection touches existing data or running work.</p> : (
          <ul className="space-y-2">
            {impact.items.map((i) => (
              <li key={i.id} className="space-y-2 rounded-md border border-border bg-surface p-3" data-testid="impact-item" data-class={i.classification} data-code={i.code}>
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  <Badge tone={CLASS_TONE[i.classification]}>{CLASS_LABEL[i.classification]}</Badge>
                  <UntrustedText value={i.title} />
                </p>
                <p className="text-sm text-muted"><UntrustedText value={i.detail} /></p>
                {i.affectedRecords > 0 || i.affectedInstances > 0 ? <p className="text-xs text-muted">Reaches {i.affectedRecords} record{i.affectedRecords === 1 ? "" : "s"} and {i.affectedInstances} running request{i.affectedInstances === 1 ? "" : "s"}.</p> : null}
                {i.classification === "unsupported" ? <p className="flex items-start gap-2 text-sm text-danger" role="alert"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{CODES.UNSAFE_CHANGE}: this cannot be migrated safely. Deselect the change that causes it.</p> : null}
                {i.classification === "potentiallyBreaking" ? resolutionControls(i) : null}
              </li>
            ))}
          </ul>
        )}
        {impact.newErrors.length > 0 ? (
          <div role="alert" className="space-y-1 rounded-md border border-border bg-surface-2 p-3 text-sm" data-testid="new-errors">
            <p className="flex items-center gap-2 font-medium text-danger"><TriangleAlert className="h-4 w-4" aria-hidden="true" />The result would have errors the model does not have now:</p>
            <ul className="list-inside list-disc">{impact.newErrors.map((e, k) => <li key={k}><span className="font-mono text-xs">{e.code}</span> <UntrustedText value={e.message} /></li>)}</ul>
          </div>
        ) : null}
      </section>

      {impact.migration.steps.length > 0 ? (
        <section aria-labelledby="mg-heading" className="space-y-2" data-testid="migration-preview">
          <h3 id="mg-heading" className="text-base font-semibold">Migration preview</h3>
          <p className="text-sm">{preview.recordsTouched} record{preview.recordsTouched === 1 ? "" : "s"} would change ({preview.valuesChanged} value{preview.valuesChanged === 1 ? "" : "s"}). Only empty values are filled and renamed values are moved; no value is overwritten or deleted.</p>
          <ul className="list-inside list-disc text-sm">
            {impact.migration.steps.map((st, k) => (
              <li key={k}>{st.kind === "backfill" ? `Fill empty ${st.entityName}.${st.fieldName} with "${String(typeof st.value === "object" && st.value ? st.value.iso : st.value)}" (${preview.perStep[k] ?? 0} records)` : st.kind === "renameKey" ? `Move ${st.entityName} values from ${st.from} to ${st.to} (${preview.perStep[k] ?? 0} records)` : `Keep the values of ${st.entityName}${st.fieldName ? `.${st.fieldName}` : ""} in the records, unchanged: ${st.note}`}</li>
            ))}
          </ul>
          {preview.samples.length > 0 ? (
            <Table caption="Records before and after the migration">
              <thead><tr><Th>Record</Th><Th>Before</Th><Th>After</Th></tr></thead>
              <tbody>{preview.samples.map((r) => <tr key={r.recordId}><Td className="text-xs">{r.entityName}</Td><Td className="font-mono text-xs">{JSON.stringify(r.before)}</Td><Td className="font-mono text-xs">{JSON.stringify(r.after)}</Td></tr>)}</tbody>
            </Table>
          ) : null}
        </section>
      ) : null}

      <section aria-labelledby="xv-heading" className="space-y-2">
        <h3 id="xv-heading" className="text-base font-semibold">Try a request on both versions</h3>
        <CrossVersionPanel
          sources={[{ id: "draft", label: "The model now", doc: base }, { id: "proposed", label: "With the selected changes", doc: evaluation.proposed.doc }]}
          data={data}
          defaultA="draft"
          defaultB="proposed"
          compact
        />
      </section>

      <section aria-labelledby="ap-heading" className="space-y-3 rounded-lg border border-border bg-surface p-4">
        <h3 id="ap-heading" className="text-base font-semibold">Approval</h3>
        <p className="text-sm text-muted">A new document never changes the application by itself. Applying writes the selected changes to the draft only. Publishing a version is a separate step.</p>
        <p className="text-sm" data-testid="apply-status" role="status">
          {blockers === 0 ? <><CircleCheck className="mr-1 inline h-4 w-4 text-success" aria-hidden="true" />Nothing blocks this change.</> : <><CircleAlert className="mr-1 inline h-4 w-4 text-danger" aria-hidden="true" />{blockers} item{blockers === 1 ? "" : "s"} must be resolved before it can be applied.</>}
        </p>
        {!confirming ? (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setConfirming(true)} disabled={busy || blockers > 0} data-testid="review-apply">Review and approve the {accepted} selected change{accepted === 1 ? "" : "s"}</Button>
            <Button variant="secondary" onClick={() => void dismiss()} disabled={busy} data-testid="dismiss-revision">Keep the model as it is</Button>
          </div>
        ) : (
          <div className="space-y-3 rounded-md border border-border-strong bg-surface-2 p-3" role="group" aria-label="Confirm the approval" data-testid="confirm-panel">
            <p className="text-sm">You are about to write {accepted} change{accepted === 1 ? "" : "s"} to the draft{preview.recordsTouched > 0 ? ` and migrate ${preview.recordsTouched} record${preview.recordsTouched === 1 ? "" : "s"}` : " (no record is changed)"}. {changed.length + schemaChanges.filter((c) => !c.informational).length - accepted} proposed change{changed.length + schemaChanges.filter((c) => !c.informational).length - accepted === 1 ? " is" : "s are"} kept out. Each decision is recorded in the audit history.</p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void apply()} disabled={busy} data-testid="confirm-apply">Apply now</Button>
              <Button variant="secondary" onClick={() => setConfirming(false)} disabled={busy}>Go back</Button>
            </div>
          </div>
        )}
        {error ? <p role="alert" className="text-sm text-danger" data-testid="apply-error"><UntrustedText value={error} /></p> : null}
        {issues.length > 0 ? <ul className="space-y-1 text-sm" data-testid="apply-issues">{issues.map((i, k) => <li key={k} className="rounded-md border border-danger px-3 py-2"><strong>{i.code}</strong>{i.path ? <> at <code className="font-mono text-xs">{i.path}</code></> : null}: <UntrustedText value={i.message} /></li>)}</ul> : null}
      </section>
    </div>
  );
}

function SchemaItem({ c, checked, onChange }: { c: SchemaChange; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <li className="space-y-2 rounded-lg border border-border bg-surface p-4" data-testid="schema-change" data-kind={c.kind}>
      <div className="flex flex-wrap items-center gap-2">
        {c.informational ? null : <Badge tone="neutral" data-testid="awaiting">{checked ? "approved by you, not yet applied" : "awaiting your approval"}</Badge>}
        <Badge tone={c.kind === "addField" || c.kind === "addEntity" ? "success" : c.informational ? "neutral" : "warning"}>
          {c.kind === "addField" ? "New field" : c.kind === "removeField" ? "Field gone" : c.kind === "retypeField" ? "Type changed" : c.kind === "enumValues" ? "Values changed" : c.kind === "addEntity" ? "New entity" : "Table gone"}
        </Badge>
        <span className="text-sm font-medium"><UntrustedText value={c.entityName} />{c.fieldName ? <>.<UntrustedText value={c.fieldName} /></> : null}</span>
      </div>
      <p className="text-sm"><UntrustedText value={c.summary} /></p>
      {c.informational ? null : (
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid="accept-schema" />
          Apply this change to the schema
        </label>
      )}
    </li>
  );
}
