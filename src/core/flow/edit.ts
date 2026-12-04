import { parseExpression } from "../expression/parser";
import { newIdIn } from "../schema/edit";
import { titleCase } from "../schema/ids";
import type { FlowProvenance, Transition, WeaveSpecDocument, Workflow, WorkflowNodeKind, WorkflowState } from "../weavespec/schema";
import { AUTO_EVENT, KINDS, nodeClassOf, sameRole } from "./kinds";
import type { WorkflowProposal } from "./generate";

/**
 * Pure designer operations on the workflows of a draft. Each returns the next document or the reason it was refused;
 * the storage layer validates the result before it is saved, so an invalid workflow is never stored.
 */

export interface FlowIssue {
  code: string;
  message: string;
  path?: string;
}

export type FlowEditResult = { ok: true; doc: WeaveSpecDocument; id?: string } | { ok: false; issues: FlowIssue[] };

const refuse = (message: string, code = "SCHEMA_VIOLATION"): FlowEditResult => ({ ok: false, issues: [{ code, message }] });
const MANUAL: FlowProvenance = { origin: "manual", note: "Written by hand in the designer." };

function withWorkflow(doc: WeaveSpecDocument, workflowId: string, change: (w: Workflow) => Workflow | string): FlowEditResult {
  const i = doc.workflows.findIndex((w) => w.id === workflowId);
  const w = doc.workflows[i];
  if (!w) return refuse("The workflow no longer exists.");
  const next = change(structuredClone(w));
  if (typeof next === "string") return refuse(next);
  const workflows = [...doc.workflows];
  workflows[i] = next;
  return { ok: true, doc: { ...doc, workflows } };
}

/** Marks a generated element as changed by hand, keeping its origin and sources. */
function touched(p: FlowProvenance | undefined): FlowProvenance {
  if (!p) return MANUAL;
  if (p.origin === "manual") return p;
  const note = p.note?.includes("Edited by hand") ? p.note : `${p.note ? `${p.note} ` : ""}Edited by hand.`.slice(0, 300);
  return { ...p, note };
}

const labelProblem = (label: string): string | null => {
  const t = label.trim();
  if (t.length < 1 || t.length > 100) return "A label needs 1 to 100 characters.";
  return null;
};

export function createWorkflow(doc: WeaveSpecDocument, name: string, entityId?: string): FlowEditResult {
  const n = name.trim();
  if (n.length < 1 || n.length > 64) return refuse("A workflow name needs 1 to 64 characters.");
  if (doc.workflows.some((w) => w.name.trim().toLowerCase() === n.toLowerCase())) return refuse(`A workflow named "${n}" already exists.`);
  if (entityId && !doc.entities.some((e) => e.id === entityId)) return refuse("The entity no longer exists.");
  const id = newIdIn(doc, "wf", n);
  const start = newIdIn(doc, "node", `${id}:start`);
  const end = newIdIn({ ...doc, workflows: [...doc.workflows, { id, name: n, states: [{ id: start, label: "Start", isInitial: true, isFinal: false }], transitions: [] }] }, "node", `${id}:end`);
  const workflow: Workflow = {
    id,
    name: n,
    ...(entityId ? { entityId } : {}),
    states: [
      { id: start, label: "Start", isInitial: true, isFinal: false, kind: "start", provenance: MANUAL },
      { id: end, label: "End", isInitial: false, isFinal: true, kind: "end", provenance: MANUAL },
    ],
    transitions: [{ id: newIdIn(doc, "tr", `${id}:start-end`), from: start, to: end, event: AUTO_EVENT, priority: 0, actions: [], provenance: MANUAL }],
  };
  return { ok: true, doc: { ...doc, workflows: [...doc.workflows, workflow] }, id };
}

export function renameWorkflow(doc: WeaveSpecDocument, workflowId: string, name: string): FlowEditResult {
  const n = name.trim();
  if (n.length < 1 || n.length > 64) return refuse("A workflow name needs 1 to 64 characters.");
  if (doc.workflows.some((w) => w.id !== workflowId && w.name.trim().toLowerCase() === n.toLowerCase())) return refuse(`A workflow named "${n}" already exists.`);
  return withWorkflow(doc, workflowId, (w) => ({ ...w, name: n }));
}

export function setWorkflowEntity(doc: WeaveSpecDocument, workflowId: string, entityId: string | null): FlowEditResult {
  if (entityId && !doc.entities.some((e) => e.id === entityId)) return refuse("The entity no longer exists.");
  return withWorkflow(doc, workflowId, (w) => {
    const { entityId: _old, ...rest } = w;
    void _old;
    return entityId ? { ...rest, entityId } : rest;
  });
}

/** Removes a workflow and the simulation scenarios that run it. */
export function removeWorkflow(doc: WeaveSpecDocument, workflowId: string): FlowEditResult {
  if (!doc.workflows.some((w) => w.id === workflowId)) return refuse("The workflow no longer exists.");
  return { ok: true, doc: { ...doc, workflows: doc.workflows.filter((w) => w.id !== workflowId), simulationScenarios: doc.simulationScenarios.filter((s) => s.workflowId !== workflowId) } };
}

/** Puts back an earlier copy of a workflow (undo and redo). The copy must be one of this draft's workflows. */
export function replaceWorkflow(doc: WeaveSpecDocument, workflow: Workflow): FlowEditResult {
  if (!doc.workflows.some((w) => w.id === workflow.id)) return refuse("The workflow no longer exists.");
  return withWorkflow(doc, workflow.id, () => structuredClone(workflow));
}

export function addNode(doc: WeaveSpecDocument, workflowId: string, kind: WorkflowNodeKind, label?: string, role?: string): FlowEditResult {
  const info = KINDS[kind];
  const text = (label ?? info.label).trim();
  const problem = labelProblem(text);
  if (problem) return refuse(problem);
  const w = doc.workflows.find((x) => x.id === workflowId);
  if (!w) return refuse("The workflow no longer exists.");
  if (kind === "start") return refuse("A workflow has exactly one start node, and this one already has it.");
  const id = newIdIn(doc, "node", `${workflowId}:${kind}:${text}:${w.states.length}`);
  const r = withWorkflow(doc, workflowId, (x) => {
    const state: WorkflowState = {
      id,
      label: text,
      isInitial: false,
      isFinal: info.nodeClass === "final",
      kind,
      provenance: MANUAL,
      ...(role ? { role: role.trim().slice(0, 64) } : {}),
      ...(kind === "return" ? { maxVisits: 3 } : {}),
      ...(kind === "notify" ? { message: "Please look at this request." } : {}),
    };
    return { ...x, states: [...x.states, state] };
  });
  return r.ok ? { ...r, id } : r;
}

export interface NodePatch {
  label?: string;
  kind?: WorkflowNodeKind;
  role?: string | null;
  maxVisits?: number | null;
  message?: string | null;
  entryActions?: WorkflowState["entryActions"] | null;
}

export function updateNode(doc: WeaveSpecDocument, workflowId: string, nodeId: string, patch: NodePatch): FlowEditResult {
  if (patch.label !== undefined) {
    const problem = labelProblem(patch.label);
    if (problem) return refuse(problem);
  }
  if (patch.maxVisits !== undefined && patch.maxVisits !== null && (!Number.isInteger(patch.maxVisits) || patch.maxVisits < 1 || patch.maxVisits > 100)) return refuse("A visit limit is a whole number from 1 to 100.");
  if (patch.message !== undefined && patch.message !== null && (patch.message.trim().length < 1 || patch.message.trim().length > 300)) return refuse("A message needs 1 to 300 characters.");
  if (patch.role !== undefined && patch.role !== null && (patch.role.trim().length < 1 || patch.role.trim().length > 64)) return refuse("A role name needs 1 to 64 characters.");
  return withWorkflow(doc, workflowId, (w) => {
    const s = w.states.find((x) => x.id === nodeId);
    if (!s) return "The node no longer exists.";
    if (patch.kind !== undefined && patch.kind !== s.kind) {
      if (patch.kind === "start" && !s.isInitial) return "Only the initial node can be the start node.";
      if (s.isInitial && patch.kind !== "start" && KINDS[patch.kind].nodeClass === "final") return "The initial node cannot be a final node.";
      s.kind = patch.kind;
      s.isFinal = KINDS[patch.kind].nodeClass === "final";
    }
    if (patch.label !== undefined) s.label = patch.label.trim();
    if (patch.role !== undefined) {
      if (patch.role === null || patch.role.trim() === "") delete s.role;
      else s.role = patch.role.trim();
    }
    if (patch.maxVisits !== undefined) {
      if (patch.maxVisits === null) delete s.maxVisits;
      else s.maxVisits = patch.maxVisits;
    }
    if (patch.message !== undefined) {
      if (patch.message === null) delete s.message;
      else s.message = patch.message.trim();
    }
    if (patch.entryActions !== undefined) {
      if (patch.entryActions === null || patch.entryActions.length === 0) delete s.entryActions;
      else s.entryActions = patch.entryActions.slice(0, 20);
    }
    s.provenance = touched(s.provenance);
    return w;
  });
}

export function removeNode(doc: WeaveSpecDocument, workflowId: string, nodeId: string): FlowEditResult {
  return withWorkflow(doc, workflowId, (w) => {
    const s = w.states.find((x) => x.id === nodeId);
    if (!s) return "The node no longer exists.";
    if (s.isInitial) return "The start node cannot be deleted. Every workflow needs exactly one.";
    return { ...w, states: w.states.filter((x) => x.id !== nodeId), transitions: w.transitions.filter((t) => t.from !== nodeId && t.to !== nodeId) };
  });
}

/** The event a new connection gets: the first event of the source kind that is not used yet. */
export function defaultEvent(w: Workflow, from: WorkflowState): string {
  if (from.kind) {
    const info = KINDS[from.kind];
    const used = new Set(w.transitions.filter((t) => t.from === from.id).map((t) => t.event));
    return info.events.find((e) => !used.has(e)) ?? info.defaultEvent ?? AUTO_EVENT;
  }
  return "next";
}

export function connect(doc: WeaveSpecDocument, workflowId: string, fromId: string, toId: string, event?: string): FlowEditResult {
  const w = doc.workflows.find((x) => x.id === workflowId);
  const from = w?.states.find((s) => s.id === fromId);
  const to = w?.states.find((s) => s.id === toId);
  if (!w || !from || !to) return refuse("Both nodes must exist.");
  if (nodeClassOf(from) === "final" || from.isFinal) return refuse(`"${from.label}" is final, so nothing leaves it.`);
  const ev = (event ?? defaultEvent(w, from)).trim();
  if (ev.length < 1 || ev.length > 64) return refuse("An event name needs 1 to 64 characters.");
  // A new transition never ties with an existing one on priority (Requirement 24.6).
  const priority = Math.max(-1, ...w.transitions.filter((t) => t.from === fromId && t.event === ev).map((t) => t.priority)) + 1;
  const id = newIdIn(doc, "tr", `${workflowId}:${fromId}:${toId}:${ev}:${w.transitions.length}`);
  const r = withWorkflow(doc, workflowId, (x) => ({ ...x, transitions: [...x.transitions, { id, from: fromId, to: toId, event: ev, priority, actions: [], provenance: MANUAL }] }));
  return r.ok ? { ...r, id } : r;
}

export interface TransitionPatch {
  event?: string;
  label?: string | null;
  guard?: string | null;
  ruleIds?: string[];
  ruleMode?: "holds" | "fails";
  priority?: number;
  to?: string;
  actions?: Transition["actions"];
}

export function updateTransition(doc: WeaveSpecDocument, workflowId: string, transitionId: string, patch: TransitionPatch): FlowEditResult {
  if (patch.event !== undefined && (patch.event.trim().length < 1 || patch.event.trim().length > 64)) return refuse("An event name needs 1 to 64 characters.");
  if (patch.label !== undefined && patch.label !== null) {
    const problem = labelProblem(patch.label);
    if (problem) return refuse(problem);
  }
  if (patch.guard !== undefined && patch.guard !== null && patch.guard.trim() !== "") {
    const p = parseExpression(patch.guard);
    if (!p.ok) return refuse(`The condition does not parse: ${p.error.message} (line ${p.error.line}, column ${p.error.column}).`, "INVALID_EXPRESSION");
  }
  if (patch.priority !== undefined && (!Number.isInteger(patch.priority) || Math.abs(patch.priority) > 1000)) return refuse("A priority is a whole number from -1000 to 1000.");
  if (patch.ruleIds && patch.ruleIds.some((id) => !doc.businessRules.some((r) => r.id === id))) return refuse("A chosen rule no longer exists.");
  return withWorkflow(doc, workflowId, (w) => {
    const t = w.transitions.find((x) => x.id === transitionId);
    if (!t) return "The transition no longer exists.";
    if (patch.to !== undefined) {
      if (!w.states.some((s) => s.id === patch.to)) return "The target node no longer exists.";
      t.to = patch.to;
    }
    if (patch.event !== undefined) t.event = patch.event.trim();
    if (patch.label !== undefined) {
      if (patch.label === null || patch.label.trim() === "") delete t.label;
      else t.label = patch.label.trim();
    }
    if (patch.guard !== undefined) {
      if (patch.guard === null || patch.guard.trim() === "") delete t.guard;
      else t.guard = patch.guard.trim();
    }
    if (patch.ruleIds !== undefined) {
      if (patch.ruleIds.length === 0) {
        delete t.ruleIds;
        delete t.ruleMode;
      } else t.ruleIds = [...new Set(patch.ruleIds)].slice(0, 20);
    }
    if (patch.ruleMode !== undefined && t.ruleIds) t.ruleMode = patch.ruleMode;
    if (patch.priority !== undefined) t.priority = patch.priority;
    if (patch.actions !== undefined) t.actions = patch.actions.slice(0, 20);
    t.provenance = touched(t.provenance);
    return w;
  });
}

export function removeTransition(doc: WeaveSpecDocument, workflowId: string, transitionId: string): FlowEditResult {
  return withWorkflow(doc, workflowId, (w) => {
    if (!w.transitions.some((t) => t.id === transitionId)) return "The transition no longer exists.";
    return { ...w, transitions: w.transitions.filter((t) => t.id !== transitionId) };
  });
}

/** Adds a generated proposal to the draft together with the roles it needs. */
export function addProposal(doc: WeaveSpecDocument, proposal: WorkflowProposal): FlowEditResult {
  if (doc.workflows.some((w) => w.id === proposal.workflow.id)) return refuse("This proposal was already added.");
  let name = proposal.workflow.name;
  for (let n = 2; doc.workflows.some((w) => w.name.trim().toLowerCase() === name.toLowerCase()); n++) name = `${proposal.workflow.name.slice(0, 58)} (${n})`;
  const roles = [...doc.roles];
  for (const r of proposal.newRoles) {
    if (roles.some((x) => sameRole(x.name, r))) continue;
    roles.push({ id: newIdIn({ ...doc, roles }, "role", titleCase(r)), name: titleCase(r).slice(0, 64) });
  }
  return { ok: true, doc: { ...doc, roles, workflows: [...doc.workflows, { ...proposal.workflow, name }] }, id: proposal.workflow.id };
}

export type FlowLayout = Record<string, { x: number; y: number }>;

/**
 * A deterministic left-to-right layout: each node sits in the column of its shortest distance from the start, and
 * nodes keep their declared order within a column. Unreachable nodes get a last column.
 */
export function autoLayout(w: Workflow): FlowLayout {
  const depth = new Map<string, number>();
  const initial = w.states.find((s) => s.isInitial);
  if (initial) {
    depth.set(initial.id, 0);
    const queue = [initial.id];
    while (queue.length > 0) {
      const id = queue.shift() as string;
      const d = depth.get(id) as number;
      for (const t of w.transitions) {
        if (t.from === id && !depth.has(t.to)) {
          depth.set(t.to, d + 1);
          queue.push(t.to);
        }
      }
    }
  }
  const last = Math.max(0, ...depth.values()) + 1;
  const rows = new Map<number, number>();
  const out: FlowLayout = {};
  for (const s of w.states) {
    const col = depth.get(s.id) ?? last;
    const row = rows.get(col) ?? 0;
    rows.set(col, row + 1);
    out[s.id] = { x: col * 260, y: row * 140 };
  }
  return out;
}
