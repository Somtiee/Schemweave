import type { Value } from "../expression/evaluator";
import { CODES } from "../registry/codes";
import type { Entity, SimulationScenario, WeaveSpecDocument } from "../weavespec/schema";
import type { ValidationIssue } from "../weavespec/validate";
import { compileFlow, type CompiledFlow } from "../flow/compile";
import { applyEvent, normalizeValue, recordOf, startInstance, type Evaluation, type HistoryEntry, type Instance, type InstanceStatus, type Notification } from "../flow/engine";
import { AUTO_EVENT } from "../flow/kinds";

/**
 * WeaveLab (Requirement 19). A simulation runs the same engine as the runtime, against the draft, entirely in memory.
 * It has no access to storage, so it cannot change an operational record, a published version or the draft, send a
 * notification or consume a budget: every record, message and budget it shows is a simulated copy.
 */

export const SIMULATED_NOTICE = "Simulated result. No operational record, notification or budget was changed.";
const EVALUATION_CODES = new Set(["STEP_LIMIT_EXCEEDED", "TYPE_MISMATCH", "UNKNOWN_FIELD", "DIVISION_BY_ZERO", "PRECISION_LIMIT_EXCEEDED"]);

export type SimRecords = Record<string, Array<Record<string, Value>>>;

export interface SimStep {
  step: number;
  event: string;
  actorRole: string | null;
  accepted: boolean;
  code?: string;
  message?: string;
  details: string[];
  stateBefore: string;
  stateAfter: string;
  status: InstanceStatus;
  records: SimRecords;
  log: HistoryEntry[];
  /** For a refused event: the conditions that were evaluated. */
  evaluations: Evaluation[];
  notifications: Notification[];
}

export interface AssertionResult {
  id: string;
  kind: "finalState" | "fieldValue";
  field?: string;
  expected: unknown;
  actual: unknown;
  result: "pass" | "fail" | "not evaluated";
}

export interface Coverage {
  visitedStates: string[];
  takenTransitions: string[];
  unreachableStates: string[];
  untakenTransitions: string[];
}

export interface SimulationRun {
  simulated: true;
  notice: string;
  scenarioId: string;
  scenarioName: string;
  workflowId: string;
  now: string;
  started: boolean;
  issues: ValidationIssue[];
  creation: HistoryEntry[];
  steps: SimStep[];
  finalState: string | null;
  finalStatus: InstanceStatus | null;
  path: string[];
  coverage: Coverage;
  assertions: AssertionResult[];
  stopped: { step: number; code: string; transitionId: string | null } | null;
  notifications: Notification[];
}

const DEFAULT_NOW = "2026-01-01";

function scenarioPath(doc: WeaveSpecDocument, scenario: SimulationScenario): string {
  const i = doc.simulationScenarios.findIndex((s) => s.id === scenario.id);
  return i >= 0 ? `simulationScenarios[${i}]` : "$.scenario";
}

/** The checks of Requirement 19.7: an invalid draft or a reference to something absent stops the run before it starts. */
export function preflight(doc: WeaveSpecDocument, scenario: SimulationScenario): { flow: CompiledFlow | null; issues: ValidationIssue[] } {
  const base = scenarioPath(doc, scenario);
  const compiled = compileFlow(doc, scenario.workflowId);
  if (!compiled.ok) return { flow: null, issues: compiled.issues };
  const flow = compiled.flow;
  const issues: ValidationIssue[] = [];
  const dangling = (path: string, message: string) => issues.push({ code: CODES.DANGLING_REFERENCE, severity: "error", path, message });
  const events = new Set(flow.workflow.transitions.map((t) => t.event).filter((e) => e !== AUTO_EVENT));
  const fields = new Set(flow.entity?.fields.map((f) => f.name) ?? []);
  if (scenario.events.length < 1 || scenario.events.length > 1000) issues.push({ code: CODES.INVALID_EVENT_COUNT, severity: "error", path: `${base}.events`, message: `a scenario needs 1 to 1,000 events, not ${scenario.events.length}` });
  scenario.events.forEach((e, j) => {
    if (!events.has(e.name)) dangling(`${base}.events[${j}].name`, `no transition of the workflow declares the event "${e.name.slice(0, 64)}"`);
    for (const k of Object.keys(e.data ?? {})) if (!fields.has(k)) dangling(`${base}.events[${j}].data.${k}`, `the field "${k.slice(0, 64)}" does not exist`);
  });
  for (const key of Object.keys(scenario.initialRecords)) if (!doc.entities.some((e) => e.id === key)) dangling(`${base}.initialRecords.${key}`, `the entity "${key.slice(0, 64)}" does not exist`);
  scenario.assertions.forEach((a, j) => {
    if (a.kind === "finalState" && !flow.workflow.states.some((s) => s.id === a.expected)) dangling(`${base}.assertions[${j}].expected`, "the expected state does not exist");
    if (a.kind === "fieldValue" && (!a.field || !fields.has(a.field))) dangling(`${base}.assertions[${j}].field`, `the field "${(a.field ?? "").slice(0, 64)}" does not exist`);
  });
  return { flow, issues };
}

function referencesOf(doc: WeaveSpecDocument, scenario: SimulationScenario): Record<string, Array<Record<string, Value>>> {
  const out: Record<string, Array<Record<string, Value>>> = {};
  for (const [entityId, list] of Object.entries(scenario.initialRecords)) {
    const entity: Entity | undefined = doc.entities.find((e) => e.id === entityId);
    out[entityId] = list.map((raw, i) => {
      const rec: Record<string, Value> = { id: typeof raw.id === "string" && raw.id !== "" ? raw.id : `${entityId}-${i + 1}` };
      for (const f of entity?.fields ?? []) {
        if (Object.prototype.hasOwnProperty.call(raw, f.name)) Object.defineProperty(rec, f.name, { value: normalizeValue(f, raw[f.name]), enumerable: true, writable: true, configurable: true });
      }
      return rec;
    });
  }
  return out;
}

function snapshot(instance: Instance, references: Record<string, Array<Record<string, Value>>>): SimRecords {
  const out: SimRecords = {};
  for (const [k, v] of Object.entries(instance.store)) if (!k.startsWith("__")) out[k] = structuredClone(v);
  for (const [k, v] of Object.entries(references)) out[k] = [...(out[k] ?? []), ...structuredClone(v)];
  return out;
}

function applyReferenceUpdates(references: Record<string, Array<Record<string, Value>>>, updated: Array<{ entityId: string; record: Record<string, Value> }>): void {
  for (const u of updated) {
    const list = references[u.entityId];
    if (!list) continue;
    const i = list.findIndex((r) => r.id === u.record.id);
    if (i >= 0) list[i] = structuredClone(u.record);
  }
}

function coverageOf(flow: CompiledFlow, history: HistoryEntry[], initial: string | null): Coverage {
  const w = flow.workflow;
  const visited = new Set<string>(initial ? [initial] : []);
  const taken = new Set<string>();
  for (const h of history) {
    visited.add(h.from);
    visited.add(h.to);
    taken.add(h.transitionId);
  }
  const reach = new Set<string>(initial ? [initial] : []);
  const queue = initial ? [initial] : [];
  while (queue.length > 0) {
    const id = queue.shift() as string;
    for (const t of w.transitions) if (t.from === id && !reach.has(t.to)) {
      reach.add(t.to);
      queue.push(t.to);
    }
  }
  return {
    visitedStates: w.states.filter((s) => visited.has(s.id)).map((s) => s.id),
    takenTransitions: w.transitions.filter((t) => taken.has(t.id)).map((t) => t.id),
    unreachableStates: w.states.filter((s) => !reach.has(s.id)).map((s) => s.id),
    untakenTransitions: w.transitions.filter((t) => !taken.has(t.id)).map((t) => t.id),
  };
}

const sameValue = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Runs a scenario from start to end. Pure: the same draft and scenario always give the same run. */
export function simulate(doc: WeaveSpecDocument, scenario: SimulationScenario): SimulationRun {
  const now = `${scenario.now ?? DEFAULT_NOW}T12:00:00.000Z`;
  const empty: SimulationRun = {
    simulated: true,
    notice: SIMULATED_NOTICE,
    scenarioId: scenario.id,
    scenarioName: scenario.name ?? scenario.id,
    workflowId: scenario.workflowId,
    now,
    started: false,
    issues: [],
    creation: [],
    steps: [],
    finalState: null,
    finalStatus: null,
    path: [],
    coverage: { visitedStates: [], takenTransitions: [], unreachableStates: [], untakenTransitions: [] },
    assertions: scenario.assertions.map((a) => ({ id: a.id, kind: a.kind, ...(a.field ? { field: a.field } : {}), expected: a.expected, actual: null, result: "not evaluated" as const })),
    stopped: null,
    notifications: [],
  };
  const pre = preflight(doc, scenario);
  if (!pre.flow || pre.issues.length > 0) return { ...empty, issues: pre.issues };
  const flow = pre.flow;
  const references = referencesOf(doc, scenario);
  const started = startInstance(flow, { instanceId: `sim-${scenario.id}`, recordId: `sim-${scenario.id}-record`, version: null }, { now, references });
  if (!started.ok) return { ...empty, issues: [{ code: started.code, severity: "error", path: "$", message: started.message }] };
  let instance = started.instance;
  const initial = flow.workflow.states.find((s) => s.isInitial)?.id ?? null;
  const steps: SimStep[] = [];
  const notifications: Notification[] = [...started.effects.notifications];
  let stopped: SimulationRun["stopped"] = null;

  scenario.events.forEach((e, j) => {
    if (stopped) return;
    const before = instance.state;
    const out = applyEvent(flow, instance, { eventId: `sim-event-${j + 1}`, name: e.name, actorRole: e.actorRole ?? null, ...(e.data ? { data: e.data } : {}) }, { now, references });
    if (out.ok) {
      instance = out.instance;
      applyReferenceUpdates(references, out.effects.updated);
      notifications.push(...out.effects.notifications);
      steps.push({ step: j + 1, event: e.name, actorRole: e.actorRole ?? null, accepted: true, details: [], stateBefore: before, stateAfter: instance.state, status: instance.status, records: snapshot(instance, references), log: out.steps, evaluations: [], notifications: out.effects.notifications });
      return;
    }
    steps.push({ step: j + 1, event: e.name, actorRole: e.actorRole ?? null, accepted: false, code: out.code, message: out.message, details: out.details, stateBefore: before, stateAfter: instance.state, status: instance.status, records: snapshot(instance, references), log: out.steps, evaluations: out.evaluations, notifications: [] });
    // Requirement 19.8: an evaluation error in a guard stops the run at this step.
    const evalError = out.evaluations.find((x) => x.code !== undefined && EVALUATION_CODES.has(x.code)) ?? out.steps.flatMap((s) => s.evaluations).find((x) => x.code !== undefined && EVALUATION_CODES.has(x.code));
    if (evalError) stopped = { step: j + 1, code: evalError.code as string, transitionId: evalError.transitionId };
  });

  const history = instance.history;
  const path = [initial, ...history.map((h) => h.to)].filter((x): x is string => x !== null);
  const record = recordOf(instance);
  const assertions: AssertionResult[] = scenario.assertions.map((a) => {
    const base = { id: a.id, kind: a.kind, ...(a.field ? { field: a.field } : {}), expected: a.expected };
    if (stopped) return { ...base, actual: null, result: "not evaluated" as const };
    const actual = a.kind === "finalState" ? instance.state : (record?.[a.field ?? ""] ?? null);
    return { ...base, actual, result: sameValue(a.expected, actual) ? ("pass" as const) : ("fail" as const) };
  });
  return {
    ...empty,
    started: true,
    creation: started.steps,
    steps,
    finalState: instance.state,
    finalStatus: instance.status,
    path,
    coverage: coverageOf(flow, history, initial),
    assertions,
    stopped,
    notifications,
  };
}

export interface RunComparison {
  sameOutcome: boolean;
  firstDifference: number | null;
  rows: Array<{ step: number; a: { event: string; state: string; accepted: boolean } | null; b: { event: string; state: string; accepted: boolean } | null; differs: boolean }>;
}

/** Side by side comparison of two runs, step by step. */
export function compareRuns(a: SimulationRun, b: SimulationRun): RunComparison {
  const n = Math.max(a.steps.length, b.steps.length);
  const rows: RunComparison["rows"] = [];
  let first: number | null = null;
  for (let i = 0; i < n; i++) {
    const x = a.steps[i];
    const y = b.steps[i];
    const ax = x ? { event: x.event, state: x.stateAfter, accepted: x.accepted } : null;
    const by = y ? { event: y.event, state: y.stateAfter, accepted: y.accepted } : null;
    const differs = JSON.stringify(ax) !== JSON.stringify(by);
    if (differs && first === null) first = i + 1;
    rows.push({ step: i + 1, a: ax, b: by, differs });
  }
  return { sameOutcome: a.finalState === b.finalState && a.finalStatus === b.finalStatus, firstDifference: first, rows };
}

/** The exported form of runs: clearly labeled as simulated. */
export function exportRuns(runs: SimulationRun[]): string {
  return `${JSON.stringify({ format: "schemweave-simulation-results", simulated: true, notice: SIMULATED_NOTICE, runs }, null, 2)}\n`;
}
