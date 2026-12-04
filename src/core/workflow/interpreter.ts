import { evaluate, type DataContext, type DateValue, type Value } from "../expression/evaluator";
import { parseExpression } from "../expression/parser";
import { ActionError, applyAction } from "./actions";
import { isApprovedActionName } from "./catalog";
import type { Transition } from "../weavespec/schema";
import type {
  ActionLogEntry,
  GuardError,
  RecordStore,
  RejectionCode,
  RunResult,
  StepResult,
  WorkflowDef,
  WorkflowEvent,
} from "./types";

function reject(
  reasonCode: RejectionCode,
  event: WorkflowEvent,
  state: string,
  store: RecordStore,
  base: { enabled: string[]; guardErrors: GuardError[]; selected?: string | null },
  failedAction?: string,
): StepResult {
  const log: ActionLogEntry = {
    eventName: event.name,
    sourceState: state,
    enabledTransitionIds: base.enabled,
    selectedTransitionId: base.selected ?? null,
    targetState: null,
    invokedActions: [],
    guardErrors: base.guardErrors,
    outcome: "rejected",
    reasonCode,
  };
  const result: StepResult = { accepted: false, reasonCode, eventName: event.name, state, store, log };
  if (failedAction !== undefined) result.failedAction = failedAction;
  return result;
}

/**
 * Guard data context (Foundation): `now`, `state` (current state id) and `event.<field>`
 * (`event.name` plus any event data). Nothing else is visible to a Guard.
 */
function guardContext(state: string, event: WorkflowEvent, now: DateValue): DataContext {
  const eventRecord: Record<string, Value> = {};
  for (const [k, v] of Object.entries(event.data ?? {})) {
    Object.defineProperty(eventRecord, k, { value: v, enumerable: true, writable: true, configurable: true });
  }
  eventRecord.name = event.name;
  return { now, state, event: eventRecord };
}

/** The result of a caller-supplied guard evaluation. */
export type GuardOutcome = { ok: true; value: boolean } | { ok: false; code: string };

/**
 * Phase 05 extension, optional so every Foundation caller and property keeps its behavior. WeaveFlow passes a guard
 * evaluator that reads the record with exact decimals and the approved rules a transition names. The evaluator must be
 * pure; if it throws, the transition counts as not enabled with TYPE_MISMATCH, like any failed guard.
 */
export interface StepOptions {
  evaluateGuard?: (transition: Transition) => GuardOutcome;
}

function custom(evaluateGuard: NonNullable<StepOptions["evaluateGuard"]>, t: Transition): GuardOutcome {
  try {
    const r = evaluateGuard(t);
    return r.ok && typeof r.value !== "boolean" ? { ok: false, code: "TYPE_MISMATCH" } : r;
  } catch {
    return { ok: false, code: "TYPE_MISMATCH" };
  }
}

/**
 * Applies one event. Never throws and never mutates `store`. A rejected step returns the
 * input state and the input store untouched, and invokes no action.
 */
export function step(
  workflow: WorkflowDef,
  state: string,
  store: RecordStore,
  event: WorkflowEvent,
  now: DateValue,
  options: StepOptions = {},
): StepResult {
  const candidates = workflow.transitions.filter((t) => t.from === state && t.event === event.name);
  const ctx = guardContext(state, event, now);
  const guardErrors: GuardError[] = [];
  const enabled: typeof candidates = [];

  for (const t of candidates) {
    if (options.evaluateGuard) {
      const r = custom(options.evaluateGuard, t);
      if (!r.ok) guardErrors.push({ transitionId: t.id, code: r.code });
      else if (r.value) enabled.push(t);
      continue;
    }
    if (t.guard === undefined) {
      enabled.push(t);
      continue;
    }
    const parsed = parseExpression(t.guard);
    if (!parsed.ok) {
      guardErrors.push({ transitionId: t.id, code: parsed.error.code });
      continue;
    }
    const outcome = evaluate(parsed.ast, ctx);
    if (!outcome.ok) {
      guardErrors.push({ transitionId: t.id, code: outcome.code });
    } else if (outcome.value === true) {
      enabled.push(t);
    } else if (typeof outcome.value !== "boolean") {
      guardErrors.push({ transitionId: t.id, code: "TYPE_MISMATCH" });
    }
  }

  const enabledIds = enabled.map((t) => t.id);
  if (enabled.length === 0) {
    return reject("NO_ENABLED_TRANSITION", event, state, store, { enabled: enabledIds, guardErrors });
  }

  let selected = enabled[0] as (typeof enabled)[number];
  for (const t of enabled) {
    if (t.priority < selected.priority) selected = t;
  }

  const base = { enabled: enabledIds, guardErrors, selected: selected.id };
  const unknown = selected.actions.find((a) => !isApprovedActionName(a.name));
  if (unknown) return reject("UNKNOWN_ACTION", event, state, store, base, unknown.name);

  const working = structuredClone(store);
  const invoked: string[] = [];
  for (const action of selected.actions) {
    try {
      applyAction(working, action.name, action.params, now);
      invoked.push(action.name);
    } catch (e) {
      const failed = e instanceof ActionError ? e.actionName : action.name;
      return reject("ACTION_FAILED", event, state, store, base, failed);
    }
  }

  const log: ActionLogEntry = {
    eventName: event.name,
    sourceState: state,
    enabledTransitionIds: enabledIds,
    selectedTransitionId: selected.id,
    targetState: selected.to,
    invokedActions: invoked,
    guardErrors,
    outcome: "accepted",
    reasonCode: null,
  };
  return { accepted: true, state: selected.to, store: working, log };
}

/** Applies events in order. Rejected events leave the state and store unchanged. */
export function run(
  workflow: WorkflowDef,
  initialState: string,
  store: RecordStore,
  events: WorkflowEvent[],
  now: DateValue,
  options: StepOptions = {},
): RunResult {
  let state = initialState;
  let current = store;
  const log: ActionLogEntry[] = [];
  for (const event of events) {
    const result = step(workflow, state, current, event, now, options);
    log.push(result.log);
    if (result.accepted) {
      state = result.state;
      current = result.store;
    }
  }
  return { finalState: state, finalStore: current, log };
}
