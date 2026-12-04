"use client";
import Link from "next/link";
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field as FormField, Input, Select } from "@/components/ui/input";
import { explorerHref } from "@/components/explorer/DocumentExplorer";
import { linksOf } from "@/core/flow/analyze";
import { removeNode, removeTransition, updateNode, updateTransition, type FlowEditResult } from "@/core/flow/edit";
import { KIND_ORDER, KINDS } from "@/core/flow/kinds";
import { executableRules } from "@/core/rules/compile";
import type { Transition, WeaveSpecDocument, Workflow, WorkflowNodeKind, WorkflowState } from "@/core/weavespec/schema";
import type { ValidationIssue } from "@/core/weavespec/validate";

export type ApplyFlow = (change: (doc: WeaveSpecDocument) => FlowEditResult, done: string) => Promise<string[] | null>;

const TONES = { error: "danger", warning: "warning", info: "info" } as const;

export function IssuesFor({ issues }: { issues: ValidationIssue[] }) {
  if (issues.length === 0) return <p className="text-xs text-muted">No issues on this element.</p>;
  return (
    <ul className="space-y-1.5" data-testid="element-issues" aria-label="Issues on this element">
      {issues.map((i, k) => (
        <li key={k} className="flex flex-wrap items-start gap-2 text-xs" data-testid="element-issue" data-code={i.code}>
          <Badge tone={TONES[i.severity]}>{i.severity}</Badge>
          <code className="font-mono">{i.code}</code>
          <span className="min-w-0 flex-1">
            <UntrustedText value={i.message} />
          </span>
        </li>
      ))}
    </ul>
  );
}

function Errors({ list }: { list: string[] }) {
  if (list.length === 0) return null;
  return (
    <ul role="alert" className="text-sm text-danger" data-testid="inspector-errors">
      {list.map((e, i) => (
        <li key={i}>{e}</li>
      ))}
    </ul>
  );
}

function Provenance({ p, doc }: { p: WorkflowState["provenance"]; doc: WeaveSpecDocument }) {
  if (!p) return <p className="text-xs text-muted">No origin recorded (written before Phase 05).</p>;
  const origin = { rule: "Generated from approved rules", procedure: "Generated from a procedure", structure: "Workflow structure added by the generator (no document source)", manual: "Written by hand" }[p.origin];
  return (
    <div className="space-y-1 text-xs" data-testid="node-provenance" data-origin={p.origin}>
      <p className="font-medium">{origin}</p>
      {p.note ? (
        <p className="text-muted">
          <UntrustedText value={p.note} />
        </p>
      ) : null}
      {(p.ruleIds ?? []).map((id) => {
        const r = doc.businessRules.find((x) => x.id === id);
        return (
          <p key={id}>
            <Link className="font-mono text-primary underline underline-offset-2" href={`/trace?id=${encodeURIComponent(id)}`}>
              {r ? r.expression : id}
            </Link>{" "}
            <span className="text-muted">({r?.status ?? "missing"})</span>
          </p>
        );
      })}
      {(p.sourceReferences ?? []).length > 0 ? (
        <div className="space-y-0.5" data-testid="node-sources">
          <p className="text-muted">{p.sourceReferences?.length} source reference{p.sourceReferences?.length === 1 ? "" : "s"}:</p>
          {(p.sourceReferences ?? []).map((s, i, all) => (
            <p key={i}>
              <Link className="text-primary underline underline-offset-2" href={explorerHref(s.documentRevisionId, s.location, all.map((x) => ({ revisionId: x.documentRevisionId, location: x.location })))} data-testid="node-open-source">
                Show source {i + 1} in the document
              </Link>
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

type ActionDraft = { name: string; entityId: string; recordId: string; field: string; value: string; role: string; message: string; amount: string };
const EMPTY_ACTION: ActionDraft = { name: "notify", entityId: "", recordId: "$record", field: "", value: "", role: "", message: "", amount: "" };

function actionParams(a: ActionDraft): Record<string, unknown> {
  switch (a.name) {
    case "setField":
      return { entityId: a.entityId, recordId: a.recordId, field: a.field, value: a.value };
    case "subtractField":
      return { entityId: a.entityId, recordId: a.recordId, field: a.field, amount: a.amount };
    case "createRecord":
      return { entityId: a.entityId, recordId: "$new", initialFields: a.field ? { [a.field]: a.value } : {} };
    case "assignRole":
      return { role: a.role };
    case "appendAuditEvent":
      return { actionCode: a.message || "WORKFLOW_NOTE", subjectId: "$record" };
    default:
      return { role: a.role, message: a.message };
  }
}

function describeAction(a: { name: string; params: Record<string, unknown> }): string {
  const p = a.params;
  if (a.name === "notify") return `notify ${String(p.role)}: ${String(p.message)}`;
  if (a.name === "assignRole") return `assign to ${String(p.role)}`;
  if (a.name === "setField") return `set ${String(p.field)} = ${String(p.value)} on ${String(p.recordId)}`;
  if (a.name === "subtractField") return `subtract ${String(p.amount)} from ${String(p.field)} on ${String(p.recordId)}`;
  if (a.name === "createRecord") return `create a record`;
  return a.name;
}

function EntryActions({ doc, workflow, node, apply }: { doc: WeaveSpecDocument; workflow: Workflow; node: WorkflowState; apply: ApplyFlow }) {
  const [draft, setDraft] = useState<ActionDraft>(EMPTY_ACTION);
  const [errors, setErrors] = useState<string[]>([]);
  const entity = doc.entities.find((e) => e.id === workflow.entityId) ?? null;
  const links = linksOf(doc, entity);
  const target = doc.entities.find((e) => e.id === draft.entityId);
  const actions = node.entryActions ?? [];
  const save = async (next: WorkflowState["entryActions"]) => {
    const r = await apply((d) => updateNode(d, workflow.id, node.id, { entryActions: next ?? null }), "Saved the entry actions.");
    setErrors(r ?? []);
    if (!r) setDraft(EMPTY_ACTION);
  };
  return (
    <section className="space-y-2" aria-label="Entry actions">
      <h4 className="text-sm font-semibold">Entry actions</h4>
      <p className="text-xs text-muted">Run from the closed catalog when the node is entered. A failed action undoes the whole step.</p>
      {actions.length === 0 ? <p className="text-xs text-muted">None.</p> : null}
      <ul className="space-y-1">
        {actions.map((a, i) => (
          <li key={i} className="flex items-center justify-between gap-2 text-xs" data-testid="entry-action">
            <span className="font-mono">
              <UntrustedText value={describeAction(a)} />
            </span>
            <Button size="sm" variant="ghost" aria-label={`Remove action ${i + 1}`} onClick={() => void save(actions.filter((_, k) => k !== i))}>
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ul>
      <div className="grid gap-2 sm:grid-cols-2">
        <FormField label="Action">
          <Select value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value, entityId: e.target.value === "subtractField" ? (links[0]?.entity.id ?? "") : (entity?.id ?? ""), recordId: e.target.value === "subtractField" ? "$lookup" : "$record" })} data-testid="action-name">
            {["notify", "assignRole", "setField", "subtractField", "createRecord", "appendAuditEvent"].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Select>
        </FormField>
        {draft.name === "notify" || draft.name === "assignRole" ? (
          <FormField label="Role">
            <Select value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })}>
              <option value="">(choose)</option>
              {doc.roles.map((r) => (
                <option key={r.id} value={r.name}>
                  {r.name}
                </option>
              ))}
            </Select>
          </FormField>
        ) : null}
        {draft.name === "notify" || draft.name === "appendAuditEvent" ? (
          <FormField label={draft.name === "notify" ? "Message" : "Action code"}>
            <Input value={draft.message} maxLength={300} onChange={(e) => setDraft({ ...draft, message: e.target.value })} />
          </FormField>
        ) : null}
        {["setField", "subtractField", "createRecord"].includes(draft.name) ? (
          <>
            <FormField label="Entity">
              <Select value={draft.entityId} onChange={(e) => setDraft({ ...draft, entityId: e.target.value, recordId: e.target.value === entity?.id ? "$record" : "$lookup" })}>
                <option value="">(choose)</option>
                {[...(entity ? [entity] : []), ...links.map((l) => l.entity)].map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.id === entity?.id ? `${e.name} (this record)` : `${e.name} (linked record)`}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField label="Field">
              <Select value={draft.field} onChange={(e) => setDraft({ ...draft, field: e.target.value })}>
                <option value="">(choose)</option>
                {(target?.fields ?? []).map((f) => (
                  <option key={f.id} value={f.name}>
                    {f.name}
                  </option>
                ))}
              </Select>
            </FormField>
            {draft.name === "subtractField" ? (
              <FormField label="Amount" hint="A number, or $record.<Field> for a field of this record">
                <Select value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })}>
                  <option value="">(choose)</option>
                  {(entity?.fields ?? []).filter((f) => ["integer", "decimal", "currency"].includes(f.fieldType)).map((f) => (
                    <option key={f.id} value={`$record.${f.name}`}>{`$record.${f.name}`}</option>
                  ))}
                </Select>
              </FormField>
            ) : (
              <FormField label="Value">
                <Input value={draft.value} onChange={(e) => setDraft({ ...draft, value: e.target.value })} />
              </FormField>
            )}
          </>
        ) : null}
      </div>
      <Button size="sm" variant="secondary" onClick={() => void save([...actions, { name: draft.name, params: actionParams(draft) }])} data-testid="add-entry-action">
        Add action
      </Button>
      <Errors list={errors} />
    </section>
  );
}

export function NodeInspector({ doc, workflow, node, issues, apply, onSelect }: { doc: WeaveSpecDocument; workflow: Workflow; node: WorkflowState; issues: ValidationIssue[]; apply: ApplyFlow; onSelect: (sel: { kind: "node" | "edge"; id: string } | null) => void }) {
  const [label, setLabel] = useState(node.label);
  const [kind, setKind] = useState<WorkflowNodeKind | "">(node.kind ?? "");
  const [role, setRole] = useState(node.role ?? "");
  const [maxVisits, setMaxVisits] = useState(node.maxVisits !== undefined ? String(node.maxVisits) : "");
  const [message, setMessage] = useState(node.message ?? "");
  const [errors, setErrors] = useState<string[]>([]);
  const outgoing = workflow.transitions.filter((t) => t.from === node.id);
  const name = (id: string) => workflow.states.find((s) => s.id === id)?.label ?? id;
  const save = async () => {
    const visits = maxVisits.trim() === "" ? null : Number(maxVisits);
    const r = await apply(
      (d) =>
        updateNode(d, workflow.id, node.id, {
          label,
          ...(kind ? { kind } : {}),
          role: role || null,
          maxVisits: visits,
          message: message.trim() === "" ? null : message,
        }),
      `Saved ${label.trim() || "the node"}.`,
    );
    setErrors(r ?? []);
  };
  return (
    <section className="space-y-4 rounded-lg border border-border bg-surface p-4" aria-label={`Node ${node.label}`} data-testid="node-inspector">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold">
          <UntrustedText value={node.label} />
        </h3>
        <Badge>{node.kind ? KINDS[node.kind].label : node.isFinal ? "Final state" : "State"}</Badge>
      </div>
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <FormField label="Label">
          <Input value={label} maxLength={100} onChange={(e) => setLabel(e.target.value)} data-testid="node-label" />
        </FormField>
        <FormField label="Kind">
          <Select value={kind} onChange={(e) => setKind(e.target.value as WorkflowNodeKind)} data-testid="node-kind" disabled={node.isInitial}>
            {node.kind ? null : <option value="">(plain state)</option>}
            {KIND_ORDER.filter((k) => k !== "start" || node.isInitial).map((k) => (
              <option key={k} value={k}>
                {KINDS[k].label}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Role" hint={kind && KINDS[kind].needsRole ? "Required for this kind" : "Optional"}>
          <Select value={role} onChange={(e) => setRole(e.target.value)} data-testid="node-role">
            <option value="">(none)</option>
            {doc.roles.map((r) => (
              <option key={r.id} value={r.name}>
                {r.name}
              </option>
            ))}
            {role && !doc.roles.some((r) => r.name === role) ? <option value={role}>{role} (not defined)</option> : null}
          </Select>
        </FormField>
        <FormField label="Visit limit" hint="Bounds a loop: the node may be entered at most this often">
          <Input value={maxVisits} inputMode="numeric" onChange={(e) => setMaxVisits(e.target.value)} data-testid="node-max-visits" />
        </FormField>
        {kind === "notify" || kind === "rejection" || kind === "completion" ? (
          <FormField label="Message" className="sm:col-span-2">
            <Input value={message} maxLength={300} onChange={(e) => setMessage(e.target.value)} data-testid="node-message" />
          </FormField>
        ) : null}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" size="sm" data-testid="save-node">
            Save node
          </Button>
          <Button
            size="sm"
            variant="danger"
            disabled={node.isInitial}
            data-testid="delete-node"
            onClick={() =>
              void apply((d) => removeNode(d, workflow.id, node.id), `Deleted ${node.label}.`).then((r) => {
                setErrors(r ?? []);
                if (!r) onSelect(null);
              })
            }
          >
            Delete node
          </Button>
        </div>
      </form>
      <Errors list={errors} />
      <IssuesFor issues={issues} />
      <Provenance p={node.provenance} doc={doc} />
      {node.kind === "create-record" || node.kind === "update-record" || node.kind === "rejection" || node.kind === "completion" || (node.entryActions ?? []).length > 0 ? <EntryActions doc={doc} workflow={workflow} node={node} apply={apply} /> : null}
      <section className="space-y-1" aria-label="Outgoing transitions">
        <h4 className="text-sm font-semibold">Outgoing transitions</h4>
        {outgoing.length === 0 ? <p className="text-xs text-muted">None.</p> : null}
        <ul className="space-y-1">
          {outgoing.map((t) => (
            <li key={t.id}>
              <button type="button" className="text-left text-sm text-primary underline underline-offset-2" onClick={() => onSelect({ kind: "edge", id: t.id })}>
                {t.label ?? t.event} to {name(t.to)} (priority {t.priority})
              </button>
            </li>
          ))}
        </ul>
      </section>
    </section>
  );
}

export function TransitionInspector({ doc, workflow, transition, issues, apply, onSelect }: { doc: WeaveSpecDocument; workflow: Workflow; transition: Transition; issues: ValidationIssue[]; apply: ApplyFlow; onSelect: (sel: { kind: "node" | "edge"; id: string } | null) => void }) {
  const [event, setEvent] = useState(transition.event);
  const [label, setLabel] = useState(transition.label ?? "");
  const [guard, setGuard] = useState(transition.guard ?? "");
  const [ruleIds, setRuleIds] = useState<string[]>(transition.ruleIds ?? []);
  const [ruleMode, setRuleMode] = useState<"holds" | "fails">(transition.ruleMode ?? "holds");
  const [priority, setPriority] = useState(String(transition.priority));
  const [to, setTo] = useState(transition.to);
  const [errors, setErrors] = useState<string[]>([]);
  const from = workflow.states.find((s) => s.id === transition.from);
  const events = from?.kind ? KINDS[from.kind].events : [];
  const usable = executableRules(doc);
  const shown = [...usable, ...doc.businessRules.filter((r) => ruleIds.includes(r.id) && !usable.includes(r))];
  const save = async () => {
    const p = Number(priority);
    const r = await apply(
      (d) => updateTransition(d, workflow.id, transition.id, { event, label: label.trim() === "" ? null : label, guard: guard.trim() === "" ? null : guard, ruleIds, ruleMode, priority: Number.isFinite(p) ? p : transition.priority, to }),
      "Saved the transition.",
    );
    setErrors(r ?? []);
  };
  return (
    <section className="space-y-4 rounded-lg border border-border bg-surface p-4" aria-label="Transition" data-testid="transition-inspector">
      <h3 className="text-base font-semibold">
        {from?.label ?? transition.from} to {workflow.states.find((s) => s.id === transition.to)?.label ?? transition.to}
      </h3>
      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <FormField label="Event">
          {events.length > 0 ? (
            <Select value={event} onChange={(e) => setEvent(e.target.value)} data-testid="transition-event">
              {[...new Set([...events, event])].map((x) => (
                <option key={x} value={x}>
                  {x}
                </option>
              ))}
            </Select>
          ) : (
            <Input value={event} maxLength={64} onChange={(e) => setEvent(e.target.value)} data-testid="transition-event" />
          )}
        </FormField>
        <FormField label="Label">
          <Input value={label} maxLength={100} onChange={(e) => setLabel(e.target.value)} data-testid="transition-label" />
        </FormField>
        <FormField label="Target">
          <Select value={to} onChange={(e) => setTo(e.target.value)} data-testid="transition-target">
            {workflow.states.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </Select>
        </FormField>
        <FormField label="Priority" hint="Lower runs first. Two transitions with the same source and event must differ.">
          <Input value={priority} inputMode="numeric" onChange={(e) => setPriority(e.target.value)} data-testid="transition-priority" />
        </FormField>
        <FormField label="Condition (optional)" hint="Expression language, for example amount > 1000 and approvals.supervisor == true" className="sm:col-span-2">
          <Input value={guard} maxLength={2000} onChange={(e) => setGuard(e.target.value)} className="font-mono" data-testid="transition-guard" />
        </FormField>
        <fieldset className="space-y-1 sm:col-span-2">
          <legend className="text-sm font-medium">Approved rules this transition depends on</legend>
          {shown.length === 0 ? <p className="text-xs text-muted">No approved rule yet. Approve rules on the rules page.</p> : null}
          {shown.map((r) => (
            <label key={r.id} className="flex items-start gap-2 text-xs">
              <input type="checkbox" checked={ruleIds.includes(r.id)} onChange={(e) => setRuleIds(e.target.checked ? [...ruleIds, r.id] : ruleIds.filter((x) => x !== r.id))} data-testid="transition-rule" data-rule={r.id} />
              <span className="font-mono">
                <UntrustedText value={r.expression} />
              </span>
              {r.status !== "approved" ? <Badge tone="danger">{r.status}</Badge> : null}
            </label>
          ))}
          {ruleIds.length > 0 ? (
            <Select value={ruleMode} onChange={(e) => setRuleMode(e.target.value as "holds" | "fails")} aria-label="When the rules" className="mt-1 max-w-xs" data-testid="transition-rule-mode">
              <option value="holds">enabled when every rule holds</option>
              <option value="fails">enabled when a rule fails</option>
            </Select>
          ) : null}
        </fieldset>
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" size="sm" data-testid="save-transition">
            Save transition
          </Button>
          <Button
            size="sm"
            variant="danger"
            data-testid="delete-transition"
            onClick={() =>
              void apply((d) => removeTransition(d, workflow.id, transition.id), "Deleted the transition.").then((r) => {
                setErrors(r ?? []);
                if (!r) onSelect(null);
              })
            }
          >
            Delete transition
          </Button>
        </div>
      </form>
      <Errors list={errors} />
      <IssuesFor issues={issues} />
      <Provenance p={transition.provenance} doc={doc} />
    </section>
  );
}
