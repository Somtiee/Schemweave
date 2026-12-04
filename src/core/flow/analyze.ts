import type { Expr } from "../expression/ast";
import { parseExpression } from "../expression/parser";
import type { GuardFinding } from "../guard/findings";
import { CODES } from "../registry/codes";
import { CONTEXT_QUALIFIERS, executableRules, fieldIdentifier, referencedFields } from "../rules/compile";
import type { BusinessRule, Entity, WeaveSpecDocument, Workflow, WorkflowState } from "../weavespec/schema";
import type { ValidationIssue } from "../weavespec/validate";
import { ACTION_PARAMS } from "../workflow/actions";
import { isApprovedActionName } from "../workflow/catalog";
import { atomsOnly, atomsWithin, complement, contradiction, intersect, intervalOf, uncovered, type Interval } from "./conditions";
import { AUTO_EVENT, KINDS, isFinalNode, nodeClassOf, sameRole } from "./kinds";

/**
 * WeaveFlow analysis of one workflow (Requirement 24.2, 24.3, 24.6 and the Phase 05 checks). Pure and deterministic.
 * Error findings make a workflow non-executable: it cannot be published or run. Warnings never block.
 */

export interface FlowLink {
  /** The qualifier rules and guards use, for example `budget` for an entity named Budget. */
  key: string;
  /** The field of the workflow's entity that holds the foreign key. */
  fieldName: string;
  entity: Entity;
}

/** Records the workflow's record links to through a foreign key, one per target entity (the first field wins). */
export function linksOf(doc: WeaveSpecDocument, entity: Entity | null): FlowLink[] {
  if (!entity) return [];
  const out: FlowLink[] = [];
  for (const f of entity.fields) {
    const target = f.foreignKey ? doc.entities.find((e) => e.id === f.foreignKey?.entityId) : undefined;
    if (!target || target.id === entity.id) continue;
    const key = fieldIdentifier(target.name);
    if (out.some((l) => l.key === key)) continue;
    out.push({ key, fieldName: f.name, entity: target });
  }
  return out;
}

/** Whether a workflow uses WeaveFlow semantics (an entity or node kinds) rather than the plain Foundation state machine. */
export const isFlowWorkflow = (w: Workflow): boolean => w.entityId !== undefined || w.states.some((s) => s.kind !== undefined);

const TOKEN = /^\$[A-Za-z]+(?:\..*)?$/;

/** Replaces parameter tokens with placeholder values of the right shape, or reports why a token cannot be bound. */
function bindForCheck(value: unknown, entity: Entity | null, links: FlowLink[], entityId: unknown): { ok: true; value: unknown } | { ok: false; message: string } {
  if (typeof value === "string" && TOKEN.test(value)) {
    if (value === "$new") return { ok: true, value: "new-record" };
    if (value === "$record") return entity ? { ok: true, value: "record" } : { ok: false, message: "$record needs the workflow to have an entity" };
    if (value === "$lookup") {
      return links.some((l) => l.entity.id === entityId) ? { ok: true, value: "lookup" } : { ok: false, message: "$lookup needs entityId to be an entity the workflow's record links to through a foreign key" };
    }
    if (value.startsWith("$record.")) {
      const name = value.slice("$record.".length);
      return entity?.fields.some((f) => f.name === name) ? { ok: true, value: "0" } : { ok: false, message: `$record.${name} names no field of the workflow's entity` };
    }
    return { ok: false, message: `the token ${value.slice(0, 40)} is not one WeaveFlow can bind` };
  }
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const r = bindForCheck(v, entity, links, entityId);
      if (!r.ok) return r;
      out[k] = r.value;
    }
    return { ok: true, value: out };
  }
  return { ok: true, value };
}

interface Ctx {
  doc: WeaveSpecDocument;
  workflow: Workflow;
  index: number;
  entity: Entity | null;
  links: FlowLink[];
  out: GuardFinding[];
  executable: Set<string>;
}

function push(c: Ctx, code: string, severity: ValidationIssue["severity"], path: string, message: string, subjectIds: string[], suggestion: string): void {
  c.out.push({ issue: { code, severity, path, message }, subjectIds: [c.workflow.id, ...subjectIds], suggestion, fix: { kind: "open", page: "workflow", id: c.workflow.id } });
}

function checkActions(c: Ctx, actions: Array<{ name: string; params: Record<string, unknown> }>, base: string, subject: string): void {
  actions.forEach((a, k) => {
    const path = `${base}[${k}]`;
    if (!isApprovedActionName(a.name)) return; // UNKNOWN_ACTION is the validator's (Requirement 2.8)
    const bound = bindForCheck(a.params, c.entity, c.links, a.params.entityId);
    if (!bound.ok) {
      push(c, CODES.UNSUPPORTED_ACTION, "error", path, `action ${a.name}: ${bound.message}`, [subject], "Correct the parameter, or remove the action.");
      return;
    }
    const schema = ACTION_PARAMS[a.name];
    if (schema && !schema.safeParse(bound.value).success) {
      push(c, CODES.UNSUPPORTED_ACTION, "error", path, `action ${a.name} has parameters it does not accept`, [subject], "Fill in every parameter the action needs.");
      return;
    }
    const entityId = a.params.entityId;
    if (typeof entityId === "string") {
      const target = c.doc.entities.find((e) => e.id === entityId);
      if (!target) {
        push(c, CODES.WORKFLOW_BROKEN_REFERENCE, "error", path, `action ${a.name} names the entity "${entityId.slice(0, 60)}", which does not exist`, [subject], "Choose an existing entity.");
        return;
      }
      const fields = new Set(target.fields.map((f) => f.name));
      const named = typeof a.params.field === "string" ? [a.params.field] : [];
      const initial = a.params.initialFields;
      if (initial && typeof initial === "object") named.push(...Object.keys(initial as Record<string, unknown>));
      for (const f of named) {
        if (f !== "id" && !fields.has(f)) push(c, CODES.WORKFLOW_BROKEN_REFERENCE, "error", path, `action ${a.name} names the field "${f.slice(0, 60)}", which ${target.name} does not have`, [subject], "Choose an existing field.");
      }
    }
  });
}

/** Field references of an expression that the WeaveFlow context cannot provide. */
function unknownReferences(c: Ctx, ast: Expr): string[] {
  if (!c.entity) return [];
  const own = new Set(c.entity.fields.map((f) => fieldIdentifier(f.name)));
  const out: string[] = [];
  for (const r of referencedFields(ast)) {
    if (r.qualifier === undefined) {
      if (r.name === "now" || r.name === "state" || own.has(r.name)) continue;
      out.push(r.name);
      continue;
    }
    if (CONTEXT_QUALIFIERS.has(r.qualifier)) continue;
    const link = c.links.find((l) => l.key === r.qualifier);
    if (link && link.entity.fields.some((f) => fieldIdentifier(f.name) === r.name)) continue;
    out.push(`${r.qualifier}.${r.name}`);
  }
  return [...new Set(out)];
}

function parsed(text: string | undefined): Expr | null {
  if (text === undefined) return null;
  const p = parseExpression(text);
  return p.ok ? p.ast : null;
}

function ruleAst(rule: BusinessRule | undefined): Expr | null {
  return rule ? parsed(rule.expression) : null;
}

/** The intervals a transition is enabled on, for one field, or null when that cannot be stated exactly. */
function transitionIntervals(c: Ctx, t: Workflow["transitions"][number]): { key: string; intervals: Interval[] } | null {
  let key: string | null = null;
  let interval: Interval = {};
  const take = (atoms: ReturnType<typeof atomsOnly>): boolean => {
    if (!atoms) return false;
    for (const a of atoms) {
      if (key !== null && key !== a.key) return false;
      key = a.key;
      interval = intersect(interval, intervalOf(a));
    }
    return true;
  };
  const g = parsed(t.guard);
  if (t.guard !== undefined && !take(g ? atomsOnly(g) : null)) return null;
  const rules = (t.ruleIds ?? []).map((id) => ruleAst(c.doc.businessRules.find((r) => r.id === id)));
  if ((t.ruleMode ?? "holds") === "holds") {
    for (const r of rules) if (!take(r ? atomsOnly(r) : null)) return null;
    return key === null ? null : { key, intervals: [interval] };
  }
  // "fails" with a single one-atom rule is the complement of that atom.
  if (rules.length !== 1 || t.guard !== undefined) return null;
  const atoms = rules[0] ? atomsOnly(rules[0]) : null;
  if (!atoms || atoms.length !== 1) return null;
  const atom = atoms[0];
  if (!atom) return null;
  return { key: atom.key, intervals: complement(intervalOf(atom)) };
}

function checkCoverage(c: Ctx, s: WorkflowState, j: number): void {
  const outgoing = c.workflow.transitions.filter((t) => t.from === s.id && t.event === AUTO_EVENT);
  if (outgoing.length === 0) return;
  if (outgoing.some((t) => t.guard === undefined && (t.ruleIds ?? []).length === 0)) return;
  const sig = (t: (typeof outgoing)[number]) => [...(t.ruleIds ?? [])].sort().join("|");
  for (const t of outgoing) {
    if (t.guard !== undefined || (t.ruleIds ?? []).length === 0 || (t.ruleMode ?? "holds") !== "holds") continue;
    if (outgoing.some((u) => u !== t && u.guard === undefined && (u.ruleMode ?? "holds") === "fails" && sig(u) === sig(t))) return;
  }
  const parts = outgoing.map((t) => transitionIntervals(c, t));
  const path = `workflows[${c.index}].states[${j}]`;
  if (parts.some((p) => p === null) || new Set(parts.map((p) => p?.key)).size !== 1) {
    push(c, CODES.ANALYSIS_INCOMPLETE, "warning", path, `could not prove that the routes out of "${s.label}" cover every case`, [s.id], "Add a route without conditions with the highest priority number as the default, or check the cases in WeaveLab.");
    return;
  }
  const gap = uncovered(parts.flatMap((p) => p?.intervals ?? []));
  if (gap) push(c, CODES.UNHANDLED_OUTCOME, "error", path, `no route out of "${s.label}" applies to ${gap}`, [s.id], "Add a route for the missing case, or a default route without conditions.");
}

/** Strongly connected components (Tarjan), in a deterministic order. */
function components(w: Workflow): string[][] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const on = new Set<string>();
  const out: string[][] = [];
  let n = 0;
  const next = (id: string) => w.transitions.filter((t) => t.from === id).map((t) => t.to);
  const visit = (v: string) => {
    index.set(v, n);
    low.set(v, n);
    n++;
    stack.push(v);
    on.add(v);
    for (const u of next(v)) {
      if (!index.has(u)) {
        visit(u);
        low.set(v, Math.min(low.get(v) as number, low.get(u) as number));
      } else if (on.has(u)) {
        low.set(v, Math.min(low.get(v) as number, index.get(u) as number));
      }
    }
    if (low.get(v) === index.get(v)) {
      const comp: string[] = [];
      let x: string | undefined;
      do {
        x = stack.pop();
        if (x === undefined) break;
        on.delete(x);
        comp.push(x);
      } while (x !== v);
      out.push(comp);
    }
  };
  for (const s of w.states) if (!index.has(s.id)) visit(s.id);
  return out;
}

export function analyzeWorkflow(doc: WeaveSpecDocument, index: number): GuardFinding[] {
  const workflow = doc.workflows[index];
  if (!workflow) return [];
  const entity = workflow.entityId ? (doc.entities.find((e) => e.id === workflow.entityId) ?? null) : null;
  const c: Ctx = { doc, workflow, index, entity, links: linksOf(doc, entity), out: [], executable: new Set(executableRules(doc).map((r) => r.id)) };
  const flow = isFlowWorkflow(workflow);
  const wPath = `workflows[${index}]`;
  const states = new Map(workflow.states.map((s) => [s.id, s]));

  if (workflow.entityId !== undefined && !entity) {
    push(c, CODES.WORKFLOW_BROKEN_REFERENCE, "error", `${wPath}.entityId`, `the workflow names the entity "${workflow.entityId.slice(0, 60)}", which does not exist`, [], "Choose the entity whose record the workflow carries.");
  }
  if (!workflow.states.some((s) => isFinalNode(s))) {
    push(c, CODES.MISSING_FINAL_STATE, "error", wPath, `workflow "${workflow.name}" has no final state`, [], "Add a completion, rejection or end node.");
  }

  workflow.states.forEach((s, j) => {
    const path = `${wPath}.states[${j}]`;
    const outgoing = workflow.transitions.filter((t) => t.from === s.id);
    const cls = nodeClassOf(s);
    if (s.kind) {
      const info = KINDS[s.kind];
      if (info.nodeClass === "final" && !s.isFinal) push(c, CODES.INVALID_NODE_CONFIGURATION, "error", path, `"${s.label}" is a ${info.label.toLowerCase()} node but is not marked final`, [s.id], "Mark the node final.");
      if (info.nodeClass !== "final" && s.isFinal) push(c, CODES.INVALID_NODE_CONFIGURATION, "error", path, `"${s.label}" is marked final but is a ${info.label.toLowerCase()} node`, [s.id], "Change the kind to completion, rejection or end, or clear the final mark.");
      if (s.kind === "start" && !s.isInitial) push(c, CODES.INVALID_NODE_CONFIGURATION, "error", path, `the start node "${s.label}" is not the initial state`, [s.id], "Make it the initial state, or change its kind.");
      if (info.needsRole && !s.role) push(c, CODES.INVALID_NODE_CONFIGURATION, "error", path, `the ${info.label.toLowerCase()} node "${s.label}" has no role`, [s.id], "Choose the role that acts at this node.");
      if ((s.kind === "trigger" || s.kind === "return") && !entity) push(c, CODES.INVALID_NODE_CONFIGURATION, "error", path, `"${s.label}" receives a record, but the workflow has no entity`, [s.id], "Choose the workflow's entity.");
      if (s.kind === "notify" && !s.message && !(s.entryActions ?? []).some((a) => a.name === "notify")) push(c, CODES.INVALID_NODE_CONFIGURATION, "error", path, `the notification node "${s.label}" has no message`, [s.id], "Write the message.");
    }
    if (s.role && !doc.roles.some((r) => sameRole(r.name, s.role))) {
      push(c, CODES.UNDEFINED_ROLE, "error", `${path}.role`, `"${s.label}" names the role "${s.role}", which the model does not define`, [s.id], `Add the role ${s.role}, or choose a defined role.`);
    }
    if (isFinalNode(s) && outgoing.length > 0) push(c, CODES.INVALID_NODE_CONFIGURATION, "error", path, `the final node "${s.label}" has outgoing transitions`, [s.id, ...outgoing.map((t) => t.id)], "Remove the transitions, or make the node non-final.");
    if (!isFinalNode(s) && outgoing.length === 0) {
      push(c, CODES.DEAD_END_STATE, "warning", path, `"${s.label}" is not final and has no outgoing transition`, [s.id], "Connect it to the next node, or mark it final.");
      if (cls === "automatic") push(c, CODES.UNHANDLED_OUTCOME, "error", path, `the automatic node "${s.label}" has no way out`, [s.id], "Connect it to the next node.");
    }
    checkActions(c, s.entryActions ?? [], `${path}.entryActions`, s.id);
    if (s.kind === "approval") {
      const events = new Set(outgoing.map((t) => t.event));
      const missing = ["approve", "reject"].filter((e) => !events.has(e));
      if (missing.length > 0) push(c, CODES.UNHANDLED_OUTCOME, "error", path, `the approval "${s.label}" has no route for ${missing.join(" or ")}`, [s.id], `Connect a ${missing.join(" and a ")} transition.`);
    }
    if (s.kind === "trigger" && !outgoing.some((t) => t.event === "submit")) push(c, CODES.UNHANDLED_OUTCOME, "error", path, `the form submission "${s.label}" has no route for submit`, [s.id], "Connect a submit transition.");
    if (s.kind === "return" && !outgoing.some((t) => t.event === "resubmit")) push(c, CODES.UNHANDLED_OUTCOME, "error", path, `"${s.label}" has no route for resubmit`, [s.id], "Connect a resubmit transition.");
    if (cls === "automatic") checkCoverage(c, s, j);
  });

  const groups = new Map<string, string[]>();
  workflow.transitions.forEach((t, j) => {
    const path = `${wPath}.transitions[${j}]`;
    const from = states.get(t.from);
    if (from) {
      const cls = nodeClassOf(from);
      if (cls === "automatic" && t.event !== AUTO_EVENT) push(c, CODES.INVALID_TRANSITION_EVENT, "error", `${path}.event`, `the automatic node "${from.label}" moves on with ${AUTO_EVENT}, not "${t.event}"`, [t.id], `Use the event ${AUTO_EVENT}.`);
      if (cls === "waiting" && t.event === AUTO_EVENT && from.kind) push(c, CODES.INVALID_TRANSITION_EVENT, "error", `${path}.event`, `"${from.label}" waits for a person, so it cannot use ${AUTO_EVENT}`, [t.id], "Name the event the person sends.");
      const allowed = from.kind ? KINDS[from.kind].events : [];
      if (from.kind && cls === "waiting" && allowed.length > 0 && !allowed.includes(t.event)) {
        push(c, CODES.INVALID_TRANSITION_EVENT, "error", `${path}.event`, `"${from.label}" answers ${allowed.join(", ")}, not "${t.event}"`, [t.id], `Use one of ${allowed.join(", ")}.`);
      }
    }
    const key = `${t.from}\u0000${t.event}\u0000${t.priority}`;
    groups.set(key, [...(groups.get(key) ?? []), t.id]);
    checkActions(c, t.actions, `${path}.actions`, t.id);

    const atoms = [];
    const g = parsed(t.guard);
    if (g) {
      atoms.push(...atomsWithin(g));
      if (flow) {
        const unknown = unknownReferences(c, g);
        if (unknown.length > 0) push(c, CODES.WORKFLOW_BROKEN_REFERENCE, "error", `${path}.guard`, `the guard reads ${unknown.join(", ")}, which the workflow does not provide`, [t.id], "Use a field of the workflow's entity, a linked entity, approvals, actor, event or now.");
      }
    }
    (t.ruleIds ?? []).forEach((ruleId, k) => {
      const rpath = `${path}.ruleIds[${k}]`;
      const rule = doc.businessRules.find((r) => r.id === ruleId);
      if (!rule) {
        push(c, CODES.WORKFLOW_BROKEN_REFERENCE, "error", rpath, `the transition depends on the rule "${ruleId.slice(0, 60)}", which does not exist`, [t.id], "Choose an existing approved rule.");
        return;
      }
      const ast = ruleAst(rule);
      if (!c.executable.has(rule.id) || !ast) {
        const why = !ast ? "does not parse" : rule.status !== "approved" ? `is ${rule.status}` : "is critical and its approval was not acknowledged";
        push(c, CODES.RULE_NOT_EXECUTABLE, "error", rpath, `the rule "${rule.expression.slice(0, 80)}" ${why}, so it cannot run`, [t.id, rule.id], "Approve the rule on the rules page, or remove it from the transition.");
        return;
      }
      if ((t.ruleMode ?? "holds") === "holds") atoms.push(...atomsWithin(ast));
      if (flow) {
        const unknown = unknownReferences(c, ast);
        if (unknown.length > 0) push(c, CODES.WORKFLOW_BROKEN_REFERENCE, "error", rpath, `the rule "${rule.expression.slice(0, 80)}" reads ${unknown.join(", ")}, which the workflow does not provide`, [t.id], "Link the entity through a foreign key, or choose another rule.");
      }
    });
    const conflict = contradiction(atoms);
    if (conflict) push(c, CODES.CONTRADICTORY_CONDITION, "error", path, `the conditions of the transition "${t.label ?? t.event}" on ${conflict.label} can never hold together`, [t.id], "Correct the guard or the rules so that some value satisfies them.");
  });
  for (const ids of groups.values()) {
    if (ids.length < 2) continue;
    const first = workflow.transitions.findIndex((t) => t.id === ids[0]);
    push(c, CODES.NONDETERMINISTIC_TRANSITION, "error", `${wPath}.transitions[${first}]`, `transitions ${ids.join(", ")} share a source, an event and a priority`, ids, "Give each transition a different priority number.");
  }

  // Reachability ignores guards (Requirement 24.2).
  const initial = workflow.states.find((s) => s.isInitial);
  if (initial) {
    const seen = new Set([initial.id]);
    const queue = [initial.id];
    while (queue.length > 0) {
      const id = queue.shift() as string;
      for (const t of workflow.transitions) {
        if (t.from === id && !seen.has(t.to)) {
          seen.add(t.to);
          queue.push(t.to);
        }
      }
    }
    workflow.states.forEach((s, j) => {
      if (!seen.has(s.id)) push(c, CODES.UNREACHABLE_STATE, "warning", `${wPath}.states[${j}]`, `"${s.label}" cannot be reached from the initial state`, [s.id], "Connect it, or delete it.");
    });
  }

  // Loops: a loop of automatic nodes never waits and never ends; a WeaveFlow loop must declare a visit limit.
  for (const comp of components(workflow)) {
    const loops = comp.length > 1 || workflow.transitions.some((t) => t.from === comp[0] && t.to === comp[0]);
    if (!loops) continue;
    const nodes = comp.map((id) => states.get(id)).filter((s): s is WorkflowState => s !== undefined);
    const order = (s: WorkflowState) => workflow.states.indexOf(s);
    nodes.sort((a, b) => order(a) - order(b));
    const first = nodes[0];
    if (!first) continue;
    const labels = nodes.map((s) => `"${s.label}"`).join(", ");
    const path = `${wPath}.states[${order(first)}]`;
    if (nodes.every((s) => nodeClassOf(s) === "automatic")) {
      push(c, CODES.INVALID_CYCLE, "error", path, `the loop through ${labels} has only automatic nodes, so it never waits and never ends`, nodes.map((s) => s.id), "Put a waiting node, such as a return for correction, in the loop, or break the loop.");
    } else if (flow && !nodes.some((s) => s.maxVisits !== undefined)) {
      push(c, CODES.UNBOUNDED_LOOP, "error", path, `the loop through ${labels} has no visit limit`, nodes.map((s) => s.id), "Set a visit limit on one node of the loop, for example 3 on the return for correction.");
    }
  }
  return c.out;
}

export function workflowFindings(doc: WeaveSpecDocument): GuardFinding[] {
  return doc.workflows.flatMap((_, i) => analyzeWorkflow(doc, i));
}
