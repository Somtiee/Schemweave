import { beforeAll, describe, expect, it } from "vitest";
import { applyEvent, recordOf, startInstance, notificationsOf, type EventOutcome, type Instance } from "../../../src/core/flow/engine";
import type { CompiledFlow } from "../../../src/core/flow/compile";
import { analyzeWorkflow } from "../../../src/core/flow/analyze";
import { correctRule, approveRule } from "../../../src/core/rules/review";
import { executableRules } from "../../../src/core/rules/compile";
import type { WeaveSpecDocument } from "../../../src/core/weavespec/schema";
import { expectCoverage } from "../../support/coverage";
import { REVIEW, budgets, compiled, flagship, type Flagship } from "./support";

expectCoverage("ROLE_NOT_PERMITTED", "workflowRejection");
expectCoverage("INVALID_INPUT", "workflowRejection");
expectCoverage("INSTANCE_NOT_ACTIVE", "workflowRejection");
expectCoverage("LOOP_LIMIT_EXCEEDED", "workflowRejection");
expectCoverage("WORKFLOW_STARTED", "audit");
expectCoverage("WORKFLOW_TRANSITIONED", "audit");
expectCoverage("WORKFLOW_COMPLETED", "audit");
expectCoverage("WORKFLOW_REJECTED", "audit");
expectCoverage("RECORD_CREATED", "audit");
expectCoverage("RECORD_UPDATED", "audit");

const NOW = "2026-03-10T10:00:00.000Z";
let f: Flagship;
let flow: CompiledFlow;
let refs: ReturnType<typeof budgets>;

beforeAll(async () => {
  f = await flagship();
  flow = compiled(f.doc, f.workflowId);
  refs = budgets(f.budgetEntityId);
}, 60_000);

const label = (fl: CompiledFlow, id: string) => fl.states.get(id)?.label ?? id;
let seq = 0;

function submit(fl: CompiledFlow, amount: string, extra: Record<string, unknown> = {}, references = refs): EventOutcome {
  seq++;
  return startInstance(
    fl,
    { instanceId: `inst-${seq}`, recordId: `rec-${seq}`, version: null, submission: { eventId: `submit-${seq}`, name: "submit", actorRole: "Requester", data: { Description: "Synthetic purchase", "Cost Center": "CC-100", Amount: amount, ...extra } } },
    { now: NOW, references },
  );
}

function act(fl: CompiledFlow, instance: Instance, name: string, role: string, data?: Record<string, unknown>, references = refs): EventOutcome {
  seq++;
  return applyEvent(fl, instance, { eventId: `ev-${seq}`, name, actorRole: role, ...(data ? { data } : {}) }, { now: NOW, references });
}

/** Approves with each role in turn until the instance stops waiting for approval. Returns the roles that approved. */
function approveAll(fl: CompiledFlow, start: Instance): { instance: Instance; approvers: string[] } {
  let instance = start;
  const approvers: string[] = [];
  for (let i = 0; i < 5 && instance.status === "active"; i++) {
    const node = fl.states.get(instance.state);
    if (node?.kind !== "approval" || !node.role) break;
    const r = act(fl, instance, "approve", node.role);
    if (!r.ok) throw new Error(`${node.role}: ${r.code} ${r.message}`);
    approvers.push(node.role);
    instance = r.instance;
  }
  return { instance, approvers };
}

function ok(r: EventOutcome): Extract<EventOutcome, { ok: true }> {
  if (!r.ok) throw new Error(`${r.code}: ${r.message} ${r.details.join("; ")}`);
  return r;
}

describe("the flagship procurement workflow generated from the synthetic documents", () => {
  it("is generated from approved rules only, with no analysis finding, and every node says where it came from", () => {
    const w = f.doc.workflows.find((x) => x.id === f.workflowId)!;
    expect(analyzeWorkflow(f.doc, f.doc.workflows.indexOf(w))).toEqual([]);
    const executable = new Set(executableRules(f.doc).map((r) => r.id));
    for (const s of w.states) {
      expect(s.provenance, s.label).toBeDefined();
      if (s.provenance?.origin === "rule") {
        expect(s.provenance.ruleIds?.length, s.label).toBeGreaterThan(0);
        for (const id of s.provenance.ruleIds ?? []) expect(executable.has(id), `${s.label} ${id}`).toBe(true);
        expect(s.provenance.sourceReferences?.length ?? 0, s.label).toBeGreaterThan(0);
      } else {
        expect(s.provenance?.origin).toBe("structure");
        expect(s.provenance?.note).toMatch(/generator/);
      }
    }
    for (const t of w.transitions) for (const id of t.ruleIds ?? []) expect(executable.has(id)).toBe(true);
    // The approvals follow the procedure order: supervisor (step 2), finance (step 3), director (step 4).
    expect(w.states.filter((s) => s.kind === "approval").map((s) => s.role)).toEqual(["Supervisor", "Finance", "Director"]);
    // The thresholds live in the rules the transitions name, not in the workflow or the engine.
    expect(JSON.stringify(w)).not.toMatch(/50000|500000/);
  });

  const cases: Array<[string, string[]]> = [
    ["0.01", ["Supervisor"]],
    ["49999.99", ["Supervisor"]],
    ["50000", ["Supervisor", "Finance"]],
    ["50000.00", ["Supervisor", "Finance"]],
    ["50000.01", ["Supervisor", "Finance"]],
    ["499999.99", ["Supervisor", "Finance"]],
    ["500000", ["Supervisor", "Finance"]],
    ["500000.01", ["Supervisor", "Finance", "Director"]],
    ["750000", ["Supervisor", "Finance", "Director"]],
  ];
  it.each(cases)("routes an amount of %s to exactly these approvers: %j", (amount, expected) => {
    const s = ok(submit(flow, amount));
    expect(label(flow, s.instance.state)).toBe("Supervisor approval");
    const { instance, approvers } = approveAll(flow, s.instance);
    expect(approvers).toEqual(expected);
    expect(instance.status).toBe("completed");
    expect(label(flow, instance.state)).toBe("Approved");
  });

  it("uses exact decimals at the threshold: 50,000.00 and 50000 route the same way, 49,999.999 does not need finance", () => {
    const a = approveAll(flow, ok(submit(flow, "49999.999")).instance);
    expect(a.approvers).toEqual(["Supervisor"]);
    const b = approveAll(flow, ok(submit(flow, "50,000.00")).instance);
    expect(b.approvers).toEqual(["Supervisor", "Finance"]);
  });

  it("refuses an approval from any role other than the one the node waits for, and changes nothing", () => {
    const s = ok(submit(flow, "60000")).instance;
    for (const role of ["Finance", "Director", "Requester", "supervisor-ish", ""]) {
      const r = act(flow, s, "approve", role);
      expect(r).toMatchObject({ ok: false, code: "ROLE_NOT_PERMITTED" });
      expect(r.instance).toBe(s);
    }
    // Role names match case-insensitively; that is a convenience, not authentication.
    expect(act(flow, s, "approve", "supervisor").ok).toBe(true);
    // Finance cannot skip the supervisor and act on the request while it waits for the supervisor.
    expect(act(flow, s, "reject", "Finance")).toMatchObject({ ok: false, code: "ROLE_NOT_PERMITTED" });
  });

  it("ends a rejected request as rejected, tells the requester, and refuses every later event", () => {
    const s = ok(submit(flow, "120000")).instance;
    const sup = ok(act(flow, s, "approve", "Supervisor")).instance;
    const rej = ok(act(flow, sup, "reject", "Finance"));
    expect(rej.instance.status).toBe("rejected");
    expect(label(flow, rej.instance.state)).toBe("Rejected");
    expect(rej.effects.audit.map((a) => a.actionCode)).toContain("WORKFLOW_REJECTED");
    expect(notificationsOf(rej.instance).map((n) => n.message)).toContain("Your purchase request was rejected.");
    for (const [name, role] of [["approve", "Finance"], ["approve", "Director"], ["resubmit", "Requester"]] as const) {
      expect(act(flow, rej.instance, name, role)).toMatchObject({ ok: false, code: "INSTANCE_NOT_ACTIVE" });
    }
  });

  it("checks the budget: an amount equal to the remaining budget passes, one cent more is rejected and the requester is told", () => {
    // CC-400 has 45,000.00 left.
    const equal = ok(submit(flow, "45000.00", { "Cost Center": "CC-400" }));
    expect(label(flow, equal.instance.state)).toBe("Supervisor approval");
    const over = ok(submit(flow, "45000.01", { "Cost Center": "CC-400" }));
    expect(over.instance.status).toBe("rejected");
    expect(label(flow, over.instance.state)).toBe("Rejected: Budget");
    expect(notificationsOf(over.instance)[0]?.message).toMatch(/must not exceed the remaining budget/);
    const below = ok(submit(flow, "44999.99", { "Cost Center": "CC-400" }));
    expect(below.instance.status).toBe("active");
  });

  it("reserves the approved amount from the budget exactly, and only on approval", () => {
    const s = ok(submit(flow, "50000.00", { "Cost Center": "CC-300" }));
    expect(s.effects.updated.filter((u) => u.entityId === f.budgetEntityId)).toEqual([]);
    const sup = ok(act(flow, s.instance, "approve", "Supervisor"));
    expect(sup.effects.updated.filter((u) => u.entityId === f.budgetEntityId)).toEqual([]);
    const fin = ok(act(flow, sup.instance, "approve", "Finance"));
    const budget = fin.effects.updated.find((u) => u.entityId === f.budgetEntityId);
    expect(budget?.record).toMatchObject({ "Cost Center": "CC-300", Remaining: "70000" });
    expect(fin.effects.audit.map((a) => a.actionCode)).toEqual(expect.arrayContaining(["WORKFLOW_TRANSITIONED", "RECORD_UPDATED", "WORKFLOW_COMPLETED"]));
    // The reference record is not copied into the instance.
    expect(fin.instance.store[f.budgetEntityId]).toBeUndefined();
  });

  it("protects against invalid input: no instance is created and every problem is named", () => {
    const cases: Array<[Record<string, unknown>, RegExp]> = [
      [{ Amount: "twelve" }, /Amount must be a number/],
      [{ Amount: "5000", "Cost Center": "CC-999" }, /does not name an existing Budget/],
      [{ Amount: "5000", Colour: "red" }, /not a field of PurchaseRequest/],
    ];
    for (const [data, message] of cases) {
      const r = submit(flow, "1", data);
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.code).toBe("INVALID_INPUT");
        expect(r.details.join(" ")).toMatch(message);
      }
    }
    // A value the type accepts but a rule refuses goes back for correction rather than being lost.
    const zero = ok(submit(flow, "0"));
    expect(label(flow, zero.instance.state)).toBe("Return for correction");
    const negative = ok(submit(flow, "-5"));
    expect(label(flow, negative.instance.state)).toBe("Return for correction");
  });

  it("returns a request for correction, resets earlier approvals on resubmission, and bounds the loop", () => {
    const s = ok(submit(flow, "60000")).instance;
    const sup = ok(act(flow, s, "approve", "Supervisor")).instance;
    expect(sup.approvals).toEqual({ supervisor: true });
    const back = ok(act(flow, sup, "return", "Finance")).instance;
    expect(label(flow, back.state)).toBe("Return for correction");
    const again = ok(act(flow, back, "resubmit", "Requester", { Amount: "40000" })).instance;
    expect(again.approvals).toEqual({});
    expect(label(flow, again.state)).toBe("Supervisor approval");
    expect(recordOf(again)?.Amount).toBe("40000");
    const done = approveAll(flow, again);
    expect(done.approvers).toEqual(["Supervisor"]);

    // The correction node may be entered three times; a fourth entry is refused and the instance stays put.
    let inst = ok(submit(flow, "0")).instance; // first entry
    inst = ok(act(flow, inst, "resubmit", "Requester", { Amount: "0" })).instance; // second
    inst = ok(act(flow, inst, "resubmit", "Requester", { Amount: "0" })).instance; // third
    const fourth = act(flow, inst, "resubmit", "Requester", { Amount: "0" });
    expect(fourth).toMatchObject({ ok: false, code: "LOOP_LIMIT_EXCEEDED" });
    expect(fourth.instance).toBe(inst);
    const withdrawn = ok(act(flow, inst, "withdraw", "Requester"));
    expect(withdrawn.instance.status).toBe("ended");
  });

  it("records the transition history with the evaluated rules, and audit events for every step", () => {
    const s = ok(submit(flow, "500000.01"));
    expect(s.effects.audit.map((a) => a.actionCode).slice(0, 2)).toEqual(["WORKFLOW_STARTED", "RECORD_CREATED"]);
    const branchStep = (inst: Instance) => inst.history.find((h) => label(flow, h.from) === "Needs Director approval?");
    const done = approveAll(flow, s.instance).instance;
    const h = branchStep(done)!;
    expect(h.automatic).toBe(true);
    const taken = h.evaluations.find((e) => e.transitionId === h.transitionId)!;
    expect(taken.rules).toEqual([{ ruleId: f.ids.director, expression: "amount > 500000", result: true }]);
    expect(done.history.filter((x) => !x.automatic).map((x) => `${x.event}:${x.actorRole}`)).toEqual(["submit:Requester", "approve:Supervisor", "approve:Finance", "approve:Director"]);
  });

  it("takes its thresholds from the approved rules: correcting a rule changes the routing without any code change", () => {
    let doc: WeaveSpecDocument = f.doc;
    const corrected = correctRule(doc, f.ids.finance, { structured: { value: "60000" } }, REVIEW);
    if (!corrected.ok) throw new Error("correct");
    doc = corrected.doc;
    // A corrected rule returns to candidate, so the workflow refuses to run until it is approved again.
    const blocked = (() => {
      try {
        compiled(doc, f.workflowId);
        return null;
      } catch (e) {
        return String(e);
      }
    })();
    expect(blocked).toMatch(/RULE_NOT_EXECUTABLE/);
    const approved = approveRule(doc, f.ids.finance, REVIEW, { acknowledgeCritical: true });
    if (!approved.ok) throw new Error("approve");
    const next = compiled(approved.doc, f.workflowId);
    expect(approveAll(next, ok(submit(next, "50000")).instance).approvers).toEqual(["Supervisor"]);
    expect(approveAll(next, ok(submit(next, "60000")).instance).approvers).toEqual(["Supervisor", "Finance"]);
  });
});
