"use client";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { GitBranch, Redo2, Undo2, Wand2 } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import { LoadingState } from "@/components/shared/StateViews";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field as FormField, Input, Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Tabs, panelId, useTabGroup } from "@/components/ui/tabs";
import { FindingList, ValidationList } from "@/components/modeling/IssueList";
import { describeFailure, useModeling, type Modeling } from "@/components/modeling/useModeling";
import { addNode, addProposal, autoLayout, connect, createWorkflow, removeNode, removeTransition, removeWorkflow, replaceWorkflow, setWorkflowEntity, type FlowEditResult, type FlowLayout } from "@/core/flow/edit";
import { proposeWorkflow, type WorkflowProposal } from "@/core/flow/generate";
import { KIND_ORDER, KINDS } from "@/core/flow/kinds";
import type { WeaveSpecDocument, Workflow, WorkflowNodeKind } from "@/core/weavespec/schema";
import { reportStorageError } from "@/lib/storage-errors";
import { useAsyncValue } from "@/lib/useAsyncValue";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { loadFlowLayout, saveFlowLayout } from "@/storage/repositories/flow";
import { DRAG_TYPE, FlowCanvas } from "./FlowCanvas";
import { NodeInspector, TransitionInspector, type ApplyFlow } from "./FlowInspector";
import { flowIssues } from "./flowIssues";
import { FlowRunner } from "./FlowRunner";

const MAX_UNDO = 50;
type Selection = { kind: "node" | "edge"; id: string } | null;

function useApply(m: Modeling, onDone?: (before: Workflow | undefined) => void, workflowId?: string): ApplyFlow {
  return useCallback<ApplyFlow>(
    async (change, done) => {
      const before = workflowId && m.doc ? structuredClone(m.doc.workflows.find((w) => w.id === workflowId)) : undefined;
      const out = await m.apply((doc) => {
        const r = change(doc);
        return r.ok ? { ok: true, doc: r.doc } : { ok: false, issues: r.issues };
      }, { done });
      if (out.ok) {
        onDone?.(before);
        return null;
      }
      return out.reason === "REFUSED" ? out.issues.map((i) => i.message) : [describeFailure(out)];
    },
    [m, onDone, workflowId],
  );
}

function GenerateDialog({ m, doc, onClose, onAdded }: { m: Modeling; doc: WeaveSpecDocument; onClose: () => void; onAdded: (id: string) => void }) {
  const [entityId, setEntityId] = useState(doc.entities[0]?.id ?? "");
  const [errors, setErrors] = useState<string[]>([]);
  const result = useMemo(() => proposeWorkflow(doc, entityId ? { entityId } : {}), [doc, entityId]);
  const proposal: WorkflowProposal | null = result.ok ? result.proposal : null;
  const add = async () => {
    if (!proposal) return;
    const out = await m.apply((d) => {
      const r = addProposal(d, proposal);
      return r.ok ? { ok: true, doc: r.doc, audit: { actionCode: "WORKFLOW_GENERATED", subjectId: proposal.workflow.id } } : { ok: false, issues: r.issues };
    }, { done: `Added the workflow ${proposal.workflow.name}. Review every node before you publish.` });
    if (out.ok) onAdded(proposal.workflow.id);
    else setErrors(out.reason === "REFUSED" ? out.issues.map((i) => i.message) : [describeFailure(out)]);
  };
  return (
    <Modal open onClose={onClose} label="Generate a workflow from approved rules">
      <div className="space-y-4" data-testid="generate-dialog">
        <h2 className="text-lg font-semibold">Generate a workflow from approved rules</h2>
        <p className="text-sm text-muted">The proposal uses only approved rules and procedures. Each node shows where it came from. Nothing is saved until you add it, and you can edit everything afterwards.</p>
        <FormField label="The record the workflow carries">
          <Select value={entityId} onChange={(e) => setEntityId(e.target.value)} data-testid="generate-entity">
            {doc.entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </Select>
        </FormField>
        {!result.ok ? <p role="alert" className="text-sm text-danger">{result.message}</p> : null}
        {proposal ? (
          <div className="space-y-2 text-sm">
            <p>
              <strong>{proposal.workflow.name}</strong>: {proposal.workflow.states.length} nodes, {proposal.workflow.transitions.length} transitions
              {proposal.newRoles.length > 0 ? `, adds the roles ${proposal.newRoles.join(", ")}` : ""}.
            </p>
            <ul className="max-h-60 space-y-1 overflow-y-auto" data-testid="proposal-notes">
              {proposal.notes.map((n, i) => (
                <li key={i} className="flex gap-2">
                  <Badge tone={n.kind === "used" ? "success" : "warning"}>{n.kind}</Badge>
                  <span>
                    <UntrustedText value={n.message} />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {errors.length > 0 ? (
          <ul role="alert" className="text-sm text-danger">
            {errors.map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void add()} disabled={!proposal} data-testid="add-proposal">
            Add to the draft
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function NewWorkflow({ m, doc, onCreated }: { m: Modeling; doc: WeaveSpecDocument; onCreated: (id: string) => void }) {
  const [name, setName] = useState("");
  const [entityId, setEntityId] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        let created = "";
        void m
          .apply((d) => {
            const r = createWorkflow(d, name, entityId || undefined);
            if (r.ok) created = r.id ?? "";
            return r.ok ? { ok: true, doc: r.doc } : { ok: false, issues: r.issues };
          }, { done: `Created the workflow ${name.trim()}.` })
          .then((out) => {
            if (out.ok) {
              setName("");
              setErrors([]);
              onCreated(created);
            } else setErrors(out.reason === "REFUSED" ? out.issues.map((i) => i.message) : [describeFailure(out)]);
          });
      }}
      aria-label="New workflow"
    >
      <FormField label="New workflow written by hand" className="min-w-48 flex-1">
        <Input value={name} maxLength={64} onChange={(e) => setName(e.target.value)} placeholder="Workflow name" data-testid="new-workflow-name" />
      </FormField>
      <FormField label="Record (optional)">
        <Select value={entityId} onChange={(e) => setEntityId(e.target.value)} data-testid="new-workflow-entity">
          <option value="">(none)</option>
          {doc.entities.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </Select>
      </FormField>
      <Button type="submit" variant="secondary" disabled={name.trim() === ""} data-testid="create-workflow">
        Create
      </Button>
      {errors.length > 0 ? (
        <p role="alert" className="w-full text-sm text-danger">
          {errors.join(" ")}
        </p>
      ) : null}
    </form>
  );
}

function ConnectForm({ workflow, apply }: { workflow: Workflow; apply: ApplyFlow }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [event, setEvent] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const sources = workflow.states.filter((s) => !s.isFinal);
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      aria-label="Add a transition"
      onSubmit={(e) => {
        e.preventDefault();
        void apply((d) => connect(d, workflow.id, from, to, event.trim() === "" ? undefined : event), "Added the transition.").then((r) => setErrors(r ?? []));
      }}
    >
      <FormField label="From">
        <Select value={from} onChange={(e) => setFrom(e.target.value)} data-testid="connect-from">
          <option value="">(choose)</option>
          {sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField label="To">
        <Select value={to} onChange={(e) => setTo(e.target.value)} data-testid="connect-to">
          <option value="">(choose)</option>
          {workflow.states.filter((s) => !s.isInitial).map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </Select>
      </FormField>
      <FormField label="Event (optional)">
        <Input value={event} maxLength={64} onChange={(e) => setEvent(e.target.value)} placeholder="default for the node" className="w-40" data-testid="connect-event" />
      </FormField>
      <Button type="submit" size="sm" variant="secondary" disabled={!from || !to} data-testid="connect-add">
        Add transition
      </Button>
      {errors.length > 0 ? (
        <p role="alert" className="w-full text-sm text-danger">
          {errors.join(" ")}
        </p>
      ) : null}
    </form>
  );
}

function Palette({ onAdd }: { onAdd: (kind: WorkflowNodeKind) => void }) {
  return (
    <div className="flex gap-1.5 overflow-x-auto rounded-lg border border-border bg-surface-2 p-1.5" role="group" aria-label="Node palette: drag onto the canvas, or press to add" data-testid="palette">
      {KIND_ORDER.filter((k) => k !== "start").map((k) => (
        <button
          key={k}
          type="button"
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(DRAG_TYPE, k);
            e.dataTransfer.effectAllowed = "move";
          }}
          onClick={() => onAdd(k)}
          title={KINDS[k].description}
          className="min-h-9 shrink-0 cursor-grab rounded-md border border-border bg-surface px-3 text-xs font-medium hover:border-border-strong"
          data-testid="palette-item"
          data-kind={k}
        >
          {KINDS[k].label}
        </button>
      ))}
    </div>
  );
}

/** The phone and keyboard view: every node as a card with its transitions, and the inspector below the selected one. */
function NodeList({ workflow, issues, selected, onSelect }: { workflow: Workflow; issues: ReturnType<typeof flowIssues>; selected: Selection; onSelect: (s: Selection) => void }) {
  const order = autoLayout(workflow);
  const states = [...workflow.states].sort((a, b) => (order[a.id]?.x ?? 0) - (order[b.id]?.x ?? 0) || (order[a.id]?.y ?? 0) - (order[b.id]?.y ?? 0));
  const name = (id: string) => workflow.states.find((s) => s.id === id)?.label ?? id;
  return (
    <ol className="space-y-2" aria-label={`Nodes of ${workflow.name}`} data-testid="node-list">
      {states.map((s) => {
        const list = issues.byId.get(s.id) ?? [];
        const errors = list.filter((i) => i.severity === "error").length;
        return (
          <li key={s.id} className={`rounded-lg border bg-surface p-3 text-sm ${selected?.id === s.id ? "border-primary" : "border-border"}`} data-testid="node-card" data-node={s.id}>
            <div className="flex flex-wrap items-center gap-2">
              <Badge>{s.kind ? KINDS[s.kind].label : s.isFinal ? "Final" : "State"}</Badge>
              <button type="button" className="font-semibold text-primary underline underline-offset-2" onClick={() => onSelect({ kind: "node", id: s.id })} aria-label={`Edit node ${s.label}`}>
                {s.label}
              </button>
              {s.role ? <span className="text-xs text-muted">Role: {s.role}</span> : null}
              {errors > 0 ? <Badge tone="danger">{errors} error{errors === 1 ? "" : "s"}</Badge> : list.length > 0 ? <Badge tone="warning">{list.length} warning{list.length === 1 ? "" : "s"}</Badge> : null}
            </div>
            <ul className="mt-1 space-y-0.5 pl-1 text-xs">
              {workflow.transitions
                .filter((t) => t.from === s.id)
                .map((t) => (
                  <li key={t.id}>
                    <button type="button" className="text-left text-primary underline underline-offset-2" onClick={() => onSelect({ kind: "edge", id: t.id })}>
                      {t.label ?? t.event} → {name(t.to)}
                    </button>
                  </li>
                ))}
            </ul>
          </li>
        );
      })}
    </ol>
  );
}

function Designer({ m, doc, workflow }: { m: Modeling; doc: WeaveSpecDocument; workflow: Workflow }) {
  const desktop = useMediaQuery("(min-width: 1024px)");
  const [selected, setSelected] = useState<Selection>(null);
  const [undo, setUndo] = useState<Workflow[]>([]);
  const [redo, setRedo] = useState<Workflow[]>([]);
  const [addKind, setAddKind] = useState<WorkflowNodeKind>("approval");
  const [toolbarErrors, setToolbarErrors] = useState<string[]>([]);
  const [layoutTick, setLayoutTick] = useState(0);
  const onDone = useCallback((before: Workflow | undefined) => {
    if (!before) return;
    setUndo((u) => [...u, before].slice(-MAX_UNDO));
    setRedo([]);
  }, []);
  const apply = useApply(m, onDone, workflow.id);
  const plain = useApply(m);
  const issues = useMemo(() => flowIssues(doc, workflow.id), [doc, workflow.id]);
  const ruleText = useMemo(() => new Map(doc.businessRules.map((r) => [r.id, r.expression])), [doc.businessRules]);

  const layoutLoader = useCallback(async (): Promise<FlowLayout> => {
    if (!m.projectId) return {};
    const r = await loadFlowLayout(m.projectId, workflow.id);
    if (!r.ok) reportStorageError(r.error);
    return r.ok ? r.value : {};
  }, [m.projectId, workflow.id]);
  const stored = useAsyncValue(layoutLoader, layoutTick);
  const [edits, setEdits] = useState<{ id: string; layout: FlowLayout }>({ id: "", layout: {} });
  const layout = useMemo(() => ({ ...(stored.value ?? {}), ...(edits.id === workflow.id ? edits.layout : {}) }), [stored.value, edits, workflow.id]);
  const saveLayout = useCallback(
    (next: FlowLayout) => {
      setEdits({ id: workflow.id, layout: next });
      if (m.projectId) void saveFlowLayout(m.projectId, workflow.id, next);
    },
    [m.projectId, workflow.id],
  );

  const step = async (kind: "undo" | "redo") => {
    const stack = kind === "undo" ? undo : redo;
    const target = stack[stack.length - 1];
    if (!target) return;
    const current = structuredClone(workflow);
    const r = await plain((d) => replaceWorkflow(d, target), kind === "undo" ? "Undid the last change." : "Redid the change.");
    if (r) {
      setToolbarErrors(r);
      return;
    }
    if (kind === "undo") {
      setUndo(undo.slice(0, -1));
      setRedo([...redo, current]);
    } else {
      setRedo(redo.slice(0, -1));
      setUndo([...undo, current]);
    }
    setSelected(null);
  };

  const add = async (kind: WorkflowNodeKind, position?: { x: number; y: number }) => {
    let id = "";
    const r = await apply((d) => {
      const out: FlowEditResult = addNode(d, workflow.id, kind);
      if (out.ok) id = out.id ?? "";
      return out;
    }, `Added a ${KINDS[kind].label.toLowerCase()} node.`);
    setToolbarErrors(r ?? []);
    if (!r && id) {
      setSelected({ kind: "node", id });
      if (position) saveLayout({ ...layout, [id]: position });
    }
  };

  const node = selected?.kind === "node" ? workflow.states.find((s) => s.id === selected.id) : undefined;
  const edge = selected?.kind === "edge" ? workflow.transitions.find((t) => t.id === selected.id) : undefined;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface p-2" role="toolbar" aria-label="Designer tools">
        <Button size="sm" variant="secondary" onClick={() => void step("undo")} disabled={undo.length === 0} data-testid="undo">
          <Undo2 className="h-3.5 w-3.5" aria-hidden="true" /> Undo
        </Button>
        <Button size="sm" variant="secondary" onClick={() => void step("redo")} disabled={redo.length === 0} data-testid="redo">
          <Redo2 className="h-3.5 w-3.5" aria-hidden="true" /> Redo
        </Button>
        <Button
          size="sm"
          variant="secondary"
          data-testid="auto-layout"
          onClick={() => {
            saveLayout(autoLayout(workflow));
            setLayoutTick((t) => t + 1);
            m.setMessage("Arranged the nodes by their distance from the start.");
          }}
        >
          Arrange automatically
        </Button>
        <Select value={addKind} onChange={(e) => setAddKind(e.target.value as WorkflowNodeKind)} aria-label="Kind of node to add" className="w-auto min-w-40" data-testid="add-node-kind">
          {KIND_ORDER.filter((k) => k !== "start").map((k) => (
            <option key={k} value={k}>
              {KINDS[k].label}
            </option>
          ))}
        </Select>
        <Button size="sm" onClick={() => void add(addKind)} data-testid="add-node">
          Add node
        </Button>
        <Select
          value={selected ? `${selected.kind}:${selected.id}` : ""}
          onChange={(e) => {
            const [kind, ...rest] = e.target.value.split(":");
            setSelected(kind ? { kind: kind as "node" | "edge", id: rest.join(":") } : null);
          }}
          aria-label="Select a node or transition to inspect"
          className="w-auto min-w-48"
          data-testid="inspect-select"
        >
          <option value="">Inspect…</option>
          <optgroup label="Nodes">
            {workflow.states.map((s) => (
              <option key={s.id} value={`node:${s.id}`}>
                {s.label}
              </option>
            ))}
          </optgroup>
          <optgroup label="Transitions">
            {workflow.transitions.map((t) => (
              <option key={t.id} value={`edge:${t.id}`}>
                {`${workflow.states.find((s) => s.id === t.from)?.label ?? t.from} → ${workflow.states.find((s) => s.id === t.to)?.label ?? t.to} (${t.label ?? t.event})`}
              </option>
            ))}
          </optgroup>
        </Select>
      </div>
      {toolbarErrors.length > 0 ? (
        <p role="alert" className="text-sm text-danger">
          {toolbarErrors.join(" ")}
        </p>
      ) : null}
      {desktop ? (
        <>
          <Palette onAdd={(k) => void add(k)} />
          <FlowCanvas
            workflow={workflow}
            layout={layout}
            editable
            selected={selected}
            issues={issues.byId}
            ruleText={ruleText}
            onSelect={setSelected}
            onMoved={saveLayout}
            onConnect={(from, to) => void apply((d) => connect(d, workflow.id, from, to), "Connected the nodes.").then((r) => setToolbarErrors(r ?? []))}
            onDropKind={(k, p) => void add(k, p)}
            onDelete={(nodeIds, edgeIds) =>
              void apply((d) => {
                let cur = d;
                for (const id of edgeIds) {
                  const r = removeTransition(cur, workflow.id, id);
                  if (r.ok) cur = r.doc;
                }
                for (const id of nodeIds) {
                  const r = removeNode(cur, workflow.id, id);
                  if (!r.ok) return r;
                  cur = r.doc;
                }
                return { ok: true, doc: cur };
              }, "Deleted the selection.").then((r) => {
                setToolbarErrors(r ?? []);
                if (!r) setSelected(null);
              })
            }
          />
        </>
      ) : (
        <>
          <p className="text-sm text-muted">On a small screen the workflow is edited as a list. Choose a node or transition to edit it.</p>
          <NodeList workflow={workflow} issues={issues} selected={selected} onSelect={setSelected} />
        </>
      )}
      <ConnectForm workflow={workflow} apply={apply} />
      {node ? <NodeInspector key={`${node.id}:${JSON.stringify(node)}`} doc={doc} workflow={workflow} node={node} issues={issues.byId.get(node.id) ?? []} apply={apply} onSelect={setSelected} /> : null}
      {edge ? <TransitionInspector key={`${edge.id}:${JSON.stringify(edge)}`} doc={doc} workflow={workflow} transition={edge} issues={issues.byId.get(edge.id) ?? []} apply={apply} onSelect={setSelected} /> : null}
      {!node && !edge ? <p className="text-sm text-muted">Select a node or a transition to edit its properties.</p> : null}
    </div>
  );
}

function Validation({ doc, workflow }: { doc: WeaveSpecDocument; workflow: Workflow }) {
  const issues = flowIssues(doc, workflow.id);
  return (
    <div className="space-y-4" data-testid="flow-validation">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={issues.errors === 0 ? "success" : "danger"} data-testid="flow-status">
          {issues.errors === 0 ? "Executable" : `${issues.errors} error${issues.errors === 1 ? "" : "s"}: cannot be published or run`}
        </Badge>
        <Badge tone={issues.warnings === 0 ? "neutral" : "warning"}>
          {issues.warnings} warning{issues.warnings === 1 ? "" : "s"}
        </Badge>
      </div>
      <p className="text-sm text-muted">Checked after every change: start and final nodes, reachability, dead ends, roles, rule and field references, contradictory conditions, unhandled outcomes, events, actions, loops and their limits, and transitions that tie.</p>
      <FindingList findings={issues.findings} label="Workflow findings" />
      {issues.validation.length > 0 ? <ValidationList issues={issues.validation} label="Validator issues of this workflow" /> : null}
      {issues.findings.length === 0 && issues.validation.length === 0 ? <p className="text-sm" data-testid="flow-clean">This workflow passes every check.</p> : null}
    </div>
  );
}

export function FlowDesigner() {
  const m = useModeling();
  const params = useSearchParams();
  const group = useTabGroup();
  const [tab, setTab] = useState("designer");
  const [chosen, setChosen] = useState<string | null>(params.get("workflow"));
  const [generating, setGenerating] = useState(false);
  const doc = m.doc;
  if (m.loading || !doc) return <LoadingState />;
  const workflow = doc.workflows.find((w) => w.id === chosen) ?? doc.workflows[0];
  return (
    <div className="space-y-5" data-testid="flow-designer">
      <p role="status" aria-live="polite" className="min-h-5 text-sm text-muted" data-testid="flow-message">
        {m.message}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {doc.workflows.length > 0 ? (
          <div role="group" aria-label="Workflow" className="flex flex-wrap gap-2" data-testid="workflow-picker">
            {doc.workflows.map((w) => (
              <button
                key={w.id}
                type="button"
                aria-pressed={w.id === workflow?.id}
                onClick={() => setChosen(w.id)}
                className={`min-h-9 rounded-md border px-3 text-sm ${w.id === workflow?.id ? "border-primary bg-primary-soft font-semibold text-primary" : "border-border-strong bg-surface"}`}
              >
                {w.name}
              </button>
            ))}
          </div>
        ) : null}
        <Button size="sm" onClick={() => setGenerating(true)} disabled={doc.entities.length === 0} data-testid="generate-workflow">
          <Wand2 className="h-3.5 w-3.5" aria-hidden="true" /> Generate from approved rules
        </Button>
      </div>
      <NewWorkflow m={m} doc={doc} onCreated={(id) => setChosen(id)} />
      {generating ? (
        <GenerateDialog
          m={m}
          doc={doc}
          onClose={() => setGenerating(false)}
          onAdded={(id) => {
            setGenerating(false);
            setChosen(id);
          }}
        />
      ) : null}
      {!workflow ? (
        <EmptyState title="This project has no workflows" icon={<GitBranch className="h-8 w-8 text-muted" aria-hidden="true" />}>
          <p>Generate one from approved rules and procedures, or write one by hand. When the documents do not say enough, start by hand and add nodes from the palette.</p>
          <p>
            <Link href="/rules" className="text-primary underline underline-offset-2">
              Review and approve rules first
            </Link>
          </p>
        </EmptyState>
      ) : (
        <WorkflowView m={m} doc={doc} workflow={workflow} tab={tab} setTab={setTab} group={group} onRemoved={() => setChosen(null)} />
      )}
    </div>
  );
}

function WorkflowView({ m, doc, workflow, tab, setTab, group, onRemoved }: { m: Modeling; doc: WeaveSpecDocument; workflow: Workflow; tab: string; setTab: (t: string) => void; group: string; onRemoved: () => void }) {
  const issues = flowIssues(doc, workflow.id);
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold tracking-tight" data-testid="workflow-name">
          <UntrustedText value={workflow.name} />
        </h2>
        <Badge>{workflow.states.length} nodes</Badge>
        <Badge>{workflow.transitions.length} transitions</Badge>
        <Badge tone={issues.errors === 0 ? "success" : "danger"} data-testid="workflow-errors">
          {issues.errors} error{issues.errors === 1 ? "" : "s"}
        </Badge>
        <label className="flex items-center gap-2 text-sm">
          Record
          <Select
            value={workflow.entityId ?? ""}
            className="w-auto min-w-36"
            onChange={(e) => void m.apply((d) => {
              const r = setWorkflowEntity(d, workflow.id, e.target.value || null);
              return r.ok ? { ok: true, doc: r.doc } : { ok: false, issues: r.issues };
            }, { done: "Changed the workflow's record." })}
            data-testid="workflow-entity"
          >
            <option value="">(none)</option>
            {doc.entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </Select>
        </label>
        <Button size="sm" variant="ghost" onClick={() => setConfirm(true)} data-testid="delete-workflow">
          Delete workflow
        </Button>
      </div>
      {confirm ? (
        <Modal open onClose={() => setConfirm(false)} label={`Delete ${workflow.name}`}>
          <div className="space-y-3">
            <h2 className="text-lg font-semibold">Delete {workflow.name}?</h2>
            <p className="text-sm">The workflow and its {doc.simulationScenarios.filter((s) => s.workflowId === workflow.id).length} simulation scenarios are removed from the draft. Published versions and running instances keep their copy.</p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setConfirm(false)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                data-testid="confirm-delete-workflow"
                onClick={() =>
                  void m.apply((d) => {
                    const r = removeWorkflow(d, workflow.id);
                    return r.ok ? { ok: true, doc: r.doc } : { ok: false, issues: r.issues };
                  }, { done: `Deleted the workflow ${workflow.name}.` }).then((out) => {
                    setConfirm(false);
                    if (out.ok) onRemoved();
                  })
                }
              >
                Delete
              </Button>
            </div>
          </div>
        </Modal>
      ) : null}
      <Tabs
        group={group}
        label="Workflow views"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "designer", label: "Designer" },
          { id: "validation", label: "Validation", badge: issues.errors + issues.warnings },
          { id: "run", label: "Publish and run" },
        ]}
      />
      <div role="tabpanel" id={panelId(group, tab)} aria-labelledby={`${group}-tab-${tab}`}>
        {tab === "designer" ? <Designer key={workflow.id} m={m} doc={doc} workflow={workflow} /> : null}
        {tab === "validation" ? <Validation doc={doc} workflow={workflow} /> : null}
        {tab === "run" ? <FlowRunner m={m} workflowId={workflow.id} /> : null}
      </div>
    </div>
  );
}
