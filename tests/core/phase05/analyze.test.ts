import { describe, expect, it } from "vitest";
import { analyzeWorkflow } from "../../../src/core/flow/analyze";
import { compileFlow } from "../../../src/core/flow/compile";
import { runAnalyzers } from "../../../src/core/guard/analyzers";
import { validate } from "../../../src/core/weavespec/validate";
import type { Workflow } from "../../../src/core/weavespec/schema";
import { expectCoverage } from "../../support/coverage";
import { docWith, rule, simpleFlow, st, tr } from "./build";

expectCoverage("MISSING_FINAL_STATE", "validation");
expectCoverage("INVALID_NODE_CONFIGURATION", "validation");
expectCoverage("UNDEFINED_ROLE", "validation");
expectCoverage("WORKFLOW_BROKEN_REFERENCE", "validation");
expectCoverage("RULE_NOT_EXECUTABLE", "validation");
expectCoverage("CONTRADICTORY_CONDITION", "validation");
expectCoverage("UNHANDLED_OUTCOME", "validation");
expectCoverage("INVALID_TRANSITION_EVENT", "validation");
expectCoverage("UNSUPPORTED_ACTION", "validation");
expectCoverage("INVALID_CYCLE", "validation");
expectCoverage("UNBOUNDED_LOOP", "validation");
expectCoverage("UNREACHABLE_STATE", "validation");
expectCoverage("DEAD_END_STATE", "validation");
expectCoverage("NONDETERMINISTIC_TRANSITION", "validation");
expectCoverage("ANALYSIS_INCOMPLETE", "validation");

const codes = (w: Workflow, rules = [rule("r-pos", "amount > 0")]) => analyzeWorkflow(docWith(w, rules), 0).map((f) => `${f.issue.severity}:${f.issue.code}`);
const errorsOf = (w: Workflow, rules = [rule("r-pos", "amount > 0")]) => codes(w, rules).filter((c) => c.startsWith("error:"));

describe("WeaveFlow analysis", () => {
  it("finds nothing in a well-formed workflow, which therefore compiles", () => {
    expect(codes(simpleFlow())).toEqual([]);
    expect(compileFlow(docWith(simpleFlow()), "wf-simple").ok).toBe(true);
  });

  it("reports a missing start through the validator and a missing end through the analyzer", () => {
    const noStart = simpleFlow();
    noStart.states[0] = { ...noStart.states[0]!, isInitial: false, kind: "wait" };
    expect(validate(docWith(noStart)).issues.map((i) => i.code)).toContain("INVALID_INITIAL_STATE");
    const noEnd = simpleFlow({ states: simpleFlow().states.filter((s) => !s.isFinal), transitions: simpleFlow().transitions.slice(0, 2) });
    expect(errorsOf(noEnd)).toContain("error:MISSING_FINAL_STATE");
  });

  it("reports unreachable and dead-end states as warnings, as Requirement 24.2 and 24.3 define them", () => {
    const w = simpleFlow();
    w.states.push(st("island", "wait"));
    expect(codes(w)).toEqual(expect.arrayContaining(["warning:UNREACHABLE_STATE", "warning:DEAD_END_STATE"]));
    expect(errorsOf(w)).toEqual([]);
  });

  it("reports missing and undefined roles", () => {
    const missing = simpleFlow();
    delete missing.states[2]!.role;
    expect(errorsOf(missing)).toContain("error:INVALID_NODE_CONFIGURATION");
    const undefinedRole = simpleFlow();
    undefinedRole.states[2]!.role = "Treasurer";
    expect(errorsOf(undefinedRole)).toContain("error:UNDEFINED_ROLE");
  });

  it("reports broken references to rules, entities, fields and the guard context", () => {
    expect(errorsOf(simpleFlow({ entityId: "ent-gone" }))).toContain("error:WORKFLOW_BROKEN_REFERENCE");
    const w = simpleFlow();
    w.transitions[1] = { ...w.transitions[1]!, ruleIds: ["rule-gone"] };
    expect(errorsOf(w)).toContain("error:WORKFLOW_BROKEN_REFERENCE");
    const g = simpleFlow();
    g.transitions[2] = { ...g.transitions[2]!, guard: "colour == \"red\"" };
    expect(errorsOf(g)).toContain("error:WORKFLOW_BROKEN_REFERENCE");
    const linked = simpleFlow();
    linked.transitions[2] = { ...linked.transitions[2]!, guard: "amount <= budget.left" };
    expect(errorsOf(linked)).toEqual([]);
    const a = simpleFlow();
    a.states[3]!.entryActions = [{ name: "setField", params: { entityId: "ent-request", recordId: "$record", field: "Colour", value: "x" } }];
    expect(errorsOf(a)).toContain("error:WORKFLOW_BROKEN_REFERENCE");
  });

  it("refuses rules that cannot run: a candidate, a rejected rule, or a critical rule without acknowledgement", () => {
    const uses = (id: string) => {
      const w = simpleFlow();
      w.transitions[2] = { ...w.transitions[2]!, ruleIds: [id] };
      return w;
    };
    expect(errorsOf(uses("r-c"), [rule("r-c", "amount > 0", "candidate")])).toContain("error:RULE_NOT_EXECUTABLE");
    expect(errorsOf(uses("r-x"), [rule("r-x", "amount > 0", "rejected")])).toContain("error:RULE_NOT_EXECUTABLE");
    expect(errorsOf(uses("r-k"), [rule("r-k", "amount > 0", "approved", { critical: true, action: "reject" })])).toContain("error:RULE_NOT_EXECUTABLE");
    expect(errorsOf(uses("r-ok"), [rule("r-ok", "amount > 0", "approved", { critical: true, action: "reject", approval: { actor: "t", at: "2026-01-01", criticalAcknowledged: true } })])).toEqual([]);
    expect(compileFlow(docWith(uses("r-c"), [rule("r-c", "amount > 0", "candidate")]), "wf-simple")).toMatchObject({ ok: false });
  });

  it("finds a transition whose conditions can never hold together", () => {
    const w = simpleFlow();
    w.transitions[2] = { ...w.transitions[2]!, guard: "amount > 100 and amount < 50" };
    expect(errorsOf(w)).toContain("error:CONTRADICTORY_CONDITION");
    const viaRule = simpleFlow();
    viaRule.transitions[2] = { ...viaRule.transitions[2]!, guard: "amount <= 90", ruleIds: ["r-min"] };
    expect(errorsOf(viaRule, [rule("r-min", "amount >= 100")])).toContain("error:CONTRADICTORY_CONDITION");
    const fine = simpleFlow();
    fine.transitions[2] = { ...fine.transitions[2]!, guard: "amount >= 100 and amount <= 100" };
    expect(errorsOf(fine)).toEqual([]);
  });

  it("finds unhandled outcomes: an approval without a reject route, and routes that leave a gap", () => {
    const noReject = simpleFlow({ transitions: simpleFlow().transitions.slice(0, 3) });
    expect(errorsOf(noReject)).toContain("error:UNHANDLED_OUTCOME");
    const branch = (guards: string[]): Workflow => ({
      id: "wf-simple",
      name: "Branch",
      entityId: "ent-request",
      states: [st("start", "start"), st("submit", "trigger", { role: "Requester" }), st("route", "branch"), st("small", "completion"), st("big", "completion")],
      transitions: [tr("start", "submit", "auto"), tr("submit", "route", "submit"), ...guards.map((g, i) => tr("route", i === 0 ? "small" : "big", "auto", { guard: g, priority: i }))],
    });
    expect(errorsOf(branch(["amount < 100", "amount >= 100"]))).toEqual([]);
    expect(errorsOf(branch(["amount < 100", "amount > 100"]))).toContain("error:UNHANDLED_OUTCOME");
    expect(errorsOf(branch(["amount <= 100", "amount > 200"]))).toContain("error:UNHANDLED_OUTCOME");
    expect(codes(branch(["amount < 100", "approvals.manager == true"]))).toContain("warning:ANALYSIS_INCOMPLETE");
    // A route with no condition is the default and covers every remaining case.
    const withDefault = branch(["amount < 100"]);
    withDefault.transitions.push(tr("route", "big", "auto", { priority: 5 }));
    expect(errorsOf(withDefault)).toEqual([]);
  });

  it("checks that events fit their nodes", () => {
    const autoFromWaiting = simpleFlow();
    autoFromWaiting.transitions[1] = { ...autoFromWaiting.transitions[1]!, event: "auto" };
    expect(errorsOf(autoFromWaiting)).toContain("error:INVALID_TRANSITION_EVENT");
    const wrongApprovalEvent = simpleFlow();
    wrongApprovalEvent.transitions[2] = { ...wrongApprovalEvent.transitions[2]!, event: "ok" };
    expect(errorsOf(wrongApprovalEvent)).toContain("error:INVALID_TRANSITION_EVENT");
    const namedFromAutomatic = simpleFlow();
    namedFromAutomatic.transitions[0] = { ...namedFromAutomatic.transitions[0]!, event: "go" };
    expect(errorsOf(namedFromAutomatic)).toContain("error:INVALID_TRANSITION_EVENT");
  });

  it("checks catalogued actions: bad parameters and tokens are unsupported, unknown names are the validator's", () => {
    const bad = simpleFlow();
    bad.states[3]!.entryActions = [{ name: "notify", params: { role: "Requester" } }];
    expect(errorsOf(bad)).toContain("error:UNSUPPORTED_ACTION");
    const token = simpleFlow();
    token.states[3]!.entryActions = [{ name: "setField", params: { entityId: "ent-request", recordId: "$somebody", field: "Amount", value: "1" } }];
    expect(errorsOf(token)).toContain("error:UNSUPPORTED_ACTION");
    const lookup = simpleFlow();
    lookup.states[3]!.entryActions = [{ name: "subtractField", params: { entityId: "ent-budget", recordId: "$lookup", field: "Left", amount: "$record.Amount" } }];
    expect(errorsOf(lookup)).toEqual([]);
    const unknown = simpleFlow();
    unknown.states[3]!.entryActions = [{ name: "sendEmail", params: {} }];
    expect(validate(docWith(unknown)).issues.map((i) => i.code)).toContain("UNKNOWN_ACTION");
  });

  it("refuses loops of automatic nodes and unbounded loops, and accepts a loop with a visit limit", () => {
    const spin: Workflow = {
      id: "wf-simple",
      name: "Spin",
      entityId: "ent-request",
      states: [st("start", "start"), st("a", "branch"), st("b", "branch"), st("done", "completion")],
      transitions: [tr("start", "a", "auto"), tr("a", "b", "auto"), tr("b", "a", "auto"), tr("b", "done", "auto", { priority: 1 })],
    };
    expect(errorsOf(spin)).toContain("error:INVALID_CYCLE");
    const loop = simpleFlow();
    loop.states.push(st("fix", "return", { role: "Requester" }));
    loop.transitions.push(tr("approve", "fix", "return", { priority: 2 }), tr("fix", "approve", "resubmit"));
    expect(errorsOf(loop)).toContain("error:UNBOUNDED_LOOP");
    loop.states[5] = { ...loop.states[5]!, maxVisits: 3 };
    expect(errorsOf(loop)).toEqual([]);
  });

  it("reports transitions that tie on source, event and priority whatever their guards (Requirement 24.6)", () => {
    const w = simpleFlow();
    w.transitions.push(tr("approve", "rejected", "approve", { guard: "amount > 10" }));
    expect(errorsOf(w)).toContain("error:NONDETERMINISTIC_TRANSITION");
  });

  it("is registered with WeaveGuard and blocks nothing in a Foundation state machine without kinds", () => {
    const plain: Workflow = {
      id: "wf-plain",
      name: "Plain",
      states: [st("draft", undefined, { isInitial: true }), st("open", undefined), st("closed", undefined, { isFinal: true })],
      transitions: [tr("draft", "open", "open"), tr("open", "draft", "reopen"), tr("open", "closed", "close")],
    };
    const doc = docWith(plain);
    expect(runAnalyzers(doc).filter((i) => i.severity === "error")).toEqual([]);
    expect(compileFlow(doc, "wf-plain").ok).toBe(true);
  });
});
