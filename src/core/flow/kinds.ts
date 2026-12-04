import type { WorkflowNodeKind, WorkflowState } from "../weavespec/schema";

/**
 * WeaveFlow node semantics. A node is automatic (it moves on by itself through transitions with the reserved event
 * `auto`), waiting (it waits for an event from a person), or final. A state without a kind is a plain
 * Foundation state: final when `isFinal`, otherwise waiting for any of its declared events.
 */
export const AUTO_EVENT = "auto";

export type NodeClass = "automatic" | "waiting" | "final";

export interface KindInfo {
  kind: WorkflowNodeKind;
  label: string;
  nodeClass: NodeClass;
  /** Events this kind answers. Empty means "any event" for a waiting node and `auto` for an automatic node. */
  events: readonly string[];
  /** The event a new connection from this kind gets first. */
  defaultEvent: string;
  needsRole: boolean;
  description: string;
}

export const KINDS: Readonly<Record<WorkflowNodeKind, KindInfo>> = {
  start: { kind: "start", label: "Start", nodeClass: "automatic", events: [AUTO_EVENT], defaultEvent: AUTO_EVENT, needsRole: false, description: "Where every instance begins. Moves on at once." },
  trigger: { kind: "trigger", label: "Form submission", nodeClass: "waiting", events: ["submit"], defaultEvent: "submit", needsRole: true, description: "Waits for the role to submit the record form." },
  validation: { kind: "validation", label: "Validation", nodeClass: "automatic", events: [AUTO_EVENT], defaultEvent: AUTO_EVENT, needsRole: false, description: "Checks the record against approved rules and routes on the result." },
  branch: { kind: "branch", label: "Condition", nodeClass: "automatic", events: [AUTO_EVENT], defaultEvent: AUTO_EVENT, needsRole: false, description: "Routes on a guard or on approved rules." },
  approval: { kind: "approval", label: "Approval", nodeClass: "waiting", events: ["approve", "reject", "return"], defaultEvent: "approve", needsRole: true, description: "Waits for the role to approve, reject or return the request." },
  assign: { kind: "assign", label: "Role assignment", nodeClass: "automatic", events: [AUTO_EVENT], defaultEvent: AUTO_EVENT, needsRole: true, description: "Assigns the request to a role and moves on." },
  "create-record": { kind: "create-record", label: "Create record", nodeClass: "automatic", events: [AUTO_EVENT], defaultEvent: AUTO_EVENT, needsRole: false, description: "Creates a record with its entry actions and moves on." },
  "update-record": { kind: "update-record", label: "Update record", nodeClass: "automatic", events: [AUTO_EVENT], defaultEvent: AUTO_EVENT, needsRole: false, description: "Changes a record with its entry actions and moves on." },
  notify: { kind: "notify", label: "Notification", nodeClass: "automatic", events: [AUTO_EVENT], defaultEvent: AUTO_EVENT, needsRole: true, description: "Leaves an in-app message for a role and moves on. Nothing is sent outside the application." },
  wait: { kind: "wait", label: "Wait", nodeClass: "waiting", events: [], defaultEvent: "continue", needsRole: false, description: "Waits for a named event." },
  return: { kind: "return", label: "Return for correction", nodeClass: "waiting", events: ["resubmit", "withdraw"], defaultEvent: "resubmit", needsRole: true, description: "Sends the request back to the role, who corrects and resubmits it or withdraws it." },
  rejection: { kind: "rejection", label: "Rejection", nodeClass: "final", events: [], defaultEvent: "", needsRole: false, description: "Ends the instance as rejected." },
  completion: { kind: "completion", label: "Completion", nodeClass: "final", events: [], defaultEvent: "", needsRole: false, description: "Ends the instance as completed." },
  end: { kind: "end", label: "End", nodeClass: "final", events: [], defaultEvent: "", needsRole: false, description: "Ends the instance." },
};

export const KIND_ORDER: readonly WorkflowNodeKind[] = ["start", "trigger", "validation", "branch", "approval", "assign", "create-record", "update-record", "notify", "wait", "return", "rejection", "completion", "end"];

/** Events that may carry record values, which then replace the corresponding fields of the workflow's record. */
export const DATA_EVENTS: ReadonlySet<string> = new Set(["submit", "resubmit"]);

export function nodeClassOf(state: WorkflowState): NodeClass {
  if (state.kind) return KINDS[state.kind].nodeClass;
  return state.isFinal ? "final" : "waiting";
}

export const isAutomatic = (state: WorkflowState): boolean => nodeClassOf(state) === "automatic";
export const isFinalNode = (state: WorkflowState): boolean => nodeClassOf(state) === "final" || state.isFinal;

/** The outcome an instance records when it reaches a final node. */
export function finalOutcome(state: WorkflowState): "completed" | "rejected" | "ended" {
  if (state.kind === "rejection") return "rejected";
  if (state.kind === "completion") return "completed";
  return "ended";
}

/** Case- and space-insensitive role comparison, so "finance" and "Finance" are the same role. */
export const sameRole = (a: string | undefined | null, b: string | undefined | null): boolean =>
  (a ?? "").trim().toLowerCase().replace(/\s+/g, " ") === (b ?? "").trim().toLowerCase().replace(/\s+/g, " ") && (a ?? "").trim() !== "";
