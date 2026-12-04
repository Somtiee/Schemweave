import { CODES } from "../registry/codes";
import { AUTO_EVENT, nodeClassOf } from "../flow/kinds";
import { compareRuns, simulate, type RunComparison, type SimulationRun } from "../lab/simulate";
import type { SimulationScenario, WeaveSpecDocument, Workflow, WorkflowState } from "../weavespec/schema";
import type { ValidationIssue } from "../weavespec/validate";

/**
 * Cross-version simulation (WeaveSync with WeaveLab). The same hypothetical request is carried through two
 * configurations by the same engine the application uses, and the two traces are laid side by side. Each configuration
 * decides for itself which approvals it needs, so the request is driven step by step: at every waiting step the role of
 * that step acts. Everything is in memory. Nothing is stored, and no record, instance or notification is created.
 */

export interface RequestInput {
  workflowId: string;
  /** The values of the workflow's record, by field name. */
  values: Record<string, unknown>;
  /** Records the workflow's record links to, by entity id (for example the budget of a cost center). */
  linked?: Record<string, Array<Record<string, unknown>>>;
  /** The date the engine reads as `now`, as YYYY-MM-DD. */
  now?: string;
  /** What approvers do at every approval step. */
  decision?: "approve" | "reject";
}

export interface ApprovalStep {
  stateId: string;
  label: string;
  role: string | null;
  event: string;
}

export interface DrivenRun {
  run: SimulationRun;
  scenario: SimulationScenario;
  approvals: ApprovalStep[];
  /** Why the walk stopped before an end, when it did. */
  stoppedBecause: string | null;
}

const MAX_STEPS = 40;
const DEFAULT_NOW = "2026-01-01";

/** The first state that waits for a person: the initial state, or the state the automatic steps after it lead to. */
function firstWaiting(w: Workflow): WorkflowState | undefined {
  let node = w.states.find((s) => s.isInitial);
  const seen = new Set<string>();
  while (node && nodeClassOf(node) === "automatic" && !seen.has(node.id)) {
    seen.add(node.id);
    const from = node.id;
    const out = w.transitions.filter((t) => t.from === from && t.event === AUTO_EVENT).sort((a, b) => a.priority - b.priority)[0];
    node = out ? w.states.find((s) => s.id === out.to) : undefined;
  }
  return node;
}

/** Walks one request through one configuration. The same input on a different configuration may need other approvals. */
export function driveRequest(doc: WeaveSpecDocument, input: RequestInput): DrivenRun {
  const workflow = doc.workflows.find((w) => w.id === input.workflowId);
  const base: SimulationScenario = {
    id: `xv-${input.workflowId}`.slice(0, 128),
    workflowId: input.workflowId,
    initialRecords: Object.fromEntries(Object.entries(input.linked ?? {}).map(([k, v]) => [k, v.map((r) => ({ ...r }))])),
    events: [],
    assertions: [],
    name: "Cross-version request",
    now: input.now ?? DEFAULT_NOW,
  };
  const events: SimulationScenario["events"] = [];
  let run: SimulationRun | null = null;
  let stoppedBecause: string | null = null;
  let submitted = false;
  let node = workflow ? firstWaiting(workflow) : undefined;
  if (!workflow) stoppedBecause = "the workflow does not exist in this configuration";
  else if (!node) stoppedBecause = "the workflow never waits for a person";
  for (let i = 0; workflow && node && i < MAX_STEPS; i++) {
    if (nodeClassOf(node) !== "waiting") break;
    let name: string;
    let data: Record<string, unknown> | undefined;
    if (node.kind === "trigger") {
      if (submitted) {
        stoppedBecause = "the request came back to its submission step";
        break;
      }
      name = "submit";
      data = input.values;
      submitted = true;
    } else if (node.kind === "return") {
      name = "resubmit";
      data = input.values;
    } else if (node.kind === "approval") name = (input.decision ?? "approve") === "approve" ? "approve" : "reject";
    else {
      const from = node.id;
      const out = workflow.transitions.find((t) => t.from === from && t.event !== AUTO_EVENT);
      if (!out) break;
      name = out.event;
    }
    events.push({ name, ...(node.role ? { actorRole: node.role } : {}), ...(data ? { data } : {}) });
    run = simulate(doc, { ...base, events });
    if (!run.started) {
      stoppedBecause = run.issues[0]?.message ?? "the request could not start";
      break;
    }
    const last = run.steps[run.steps.length - 1];
    if (last && !last.accepted) {
      stoppedBecause = `${last.code ?? "refused"}: ${last.message ?? "the step was refused"}`;
      break;
    }
    if (run.stopped) {
      stoppedBecause = `the engine stopped at step ${run.stopped.step} (${run.stopped.code})`;
      break;
    }
    if (run.finalStatus !== "active") break;
    const at: string | null = run.finalState;
    node = workflow.states.find((s) => s.id === at);
  }
  if (run && run.finalStatus === "active" && stoppedBecause === null) stoppedBecause = "the request is waiting for something this walk does not send";
  // A run is always returned, so that both sides can be shown even when one of them could not start.
  const final: SimulationRun = run ?? simulate(doc, { ...base, events: [{ name: "submit", data: input.values }] });
  const approvals: ApprovalStep[] = [];
  for (const s of final.steps) {
    if (!s.accepted || s.event !== "approve") continue;
    const at = workflow?.states.find((x) => x.id === s.stateBefore);
    if (at?.kind === "approval") approvals.push({ stateId: at.id, label: at.label, role: at.role ?? null, event: s.event });
  }
  return { run: final, scenario: { ...base, events }, approvals, stoppedBecause };
}
export interface RuleDifference {
  ruleId: string;
  expressionA: string | null;
  expressionB: string | null;
  resultA: boolean | null | "not evaluated";
  resultB: boolean | null | "not evaluated";
}

export interface CrossResult {
  issues: ValidationIssue[];
  a: DrivenRun;
  b: DrivenRun;
  comparison: RunComparison;
  approvalsA: ApprovalStep[];
  approvalsB: ApprovalStep[];
  outcomeA: string;
  outcomeB: string;
  /** The final state or its status differs, or a different number of approvals was needed. */
  changed: boolean;
  ruleDifferences: RuleDifference[];
  labelA: (stateId: string) => string;
  labelB: (stateId: string) => string;
}

function evaluations(run: SimulationRun): Map<string, { expression: string; result: boolean | null }> {
  const out = new Map<string, { expression: string; result: boolean | null }>();
  for (const s of run.steps) for (const h of [...s.log, ...run.creation]) for (const e of h.evaluations) for (const r of e.rules) out.set(r.ruleId, { expression: r.expression, result: r.result });
  return out;
}

export function crossSimulate(docA: WeaveSpecDocument, docB: WeaveSpecDocument, input: RequestInput): CrossResult {
  const issues: ValidationIssue[] = [];
  for (const [label, doc] of [["the first", docA], ["the second", docB]] as const) {
    if (!doc.workflows.some((w) => w.id === input.workflowId)) issues.push({ code: CODES.DANGLING_REFERENCE, severity: "error", path: "$.workflowId", message: `the workflow does not exist in ${label} configuration` });
  }
  const a = driveRequest(docA, input);
  const b = driveRequest(docB, input);
  const comparison = compareRuns(a.run, b.run);
  const ea = evaluations(a.run);
  const eb = evaluations(b.run);
  const ruleDifferences: RuleDifference[] = [];
  for (const id of [...new Set([...ea.keys(), ...eb.keys()])].sort()) {
    const x = ea.get(id);
    const y = eb.get(id);
    if (x?.expression === y?.expression && x?.result === y?.result) continue;
    ruleDifferences.push({ ruleId: id, expressionA: x?.expression ?? null, expressionB: y?.expression ?? null, resultA: x ? x.result : "not evaluated", resultB: y ? y.result : "not evaluated" });
  }
  const labelOf = (doc: WeaveSpecDocument) => (id: string) => doc.workflows.find((w) => w.id === input.workflowId)?.states.find((s) => s.id === id)?.label ?? id;
  const outcome = (r: DrivenRun) => `${r.run.finalStatus ?? "not started"}${r.run.finalState ? ` at ${labelOf(r === a ? docA : docB)(r.run.finalState)}` : ""}`;
  const changed = !comparison.sameOutcome || a.approvals.length !== b.approvals.length || comparison.firstDifference !== null;
  return { issues, a, b, comparison, approvalsA: a.approvals, approvalsB: b.approvals, outcomeA: outcome(a), outcomeB: outcome(b), changed, ruleDifferences, labelA: labelOf(docA), labelB: labelOf(docB) };
}
