import type { DateValue, Value } from "../expression/evaluator";
import type { Workflow } from "../weavespec/schema";

/** In-memory records per entity id. Every record carries its own `id` field. */
export interface RecordStore {
  [entityId: string]: Record<string, Value>[];
}

export interface WorkflowEvent {
  name: string;
  /** Optional event data, visible to guards as `event.<field>`. */
  data?: Record<string, Value>;
}

export interface GuardError {
  transitionId: string;
  code: string;
}

export interface ActionLogEntry {
  eventName: string;
  sourceState: string;
  /** Every transition that was enabled, in declared order. */
  enabledTransitionIds: string[];
  selectedTransitionId: string | null;
  targetState: string | null;
  /** Action names in declared order. Empty unless the step was accepted. */
  invokedActions: string[];
  guardErrors: GuardError[];
  outcome: "accepted" | "rejected";
  reasonCode: "NO_ENABLED_TRANSITION" | "UNKNOWN_ACTION" | "ACTION_FAILED" | null;
}

export type RejectionCode = "NO_ENABLED_TRANSITION" | "UNKNOWN_ACTION" | "ACTION_FAILED";

export type StepResult =
  | { accepted: true; state: string; store: RecordStore; log: ActionLogEntry }
  | {
      accepted: false;
      reasonCode: RejectionCode;
      eventName: string;
      state: string;
      store: RecordStore;
      failedAction?: string;
      log: ActionLogEntry;
    };

export interface RunResult {
  finalState: string;
  finalStore: RecordStore;
  log: ActionLogEntry[];
}

export type WorkflowDef = Workflow;
export type { DateValue };
