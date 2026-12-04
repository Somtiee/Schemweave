import { beforeAll, describe, expect, it } from "vitest";
import { fc } from "../../support/fc-config";
import { saveScenario } from "../../../src/core/lab/scenarios";
import { compareRuns, exportRuns, simulate, SIMULATED_NOTICE } from "../../../src/core/lab/simulate";
import type { SimulationScenario, WeaveSpecDocument } from "../../../src/core/weavespec/schema";
import { serializeWeaveSpec } from "../../../src/core/weavespec/serialize";
import { expectCoverage } from "../../support/coverage";
import { docWith, simpleFlow, tr } from "./build";
import { flagship, type Flagship } from "./support";

expectCoverage("INVALID_EVENT_COUNT", "validation");
expectCoverage("DANGLING_REFERENCE", "validation");

let f: Flagship;
beforeAll(async () => {
  f = await flagship();
}, 60_000);

function deepFreeze<T>(v: T): T {
  if (v && typeof v === "object") {
    for (const x of Object.values(v as Record<string, unknown>)) deepFreeze(x);
    Object.freeze(v);
  }
  return v;
}

function scenario(amount: string, approvers: string[], extra: Partial<SimulationScenario> = {}): SimulationScenario {
  return {
    id: `sc-${amount}-${approvers.join("-")}`,
    name: `Amount ${amount}`,
    workflowId: f.workflowId,
    now: "2026-03-10",
    initialRecords: { [f.budgetEntityId]: [{ id: "b1", "Cost Center": "CC-100", Department: "Ops", Remaining: "800000.00" }] },
    events: [{ name: "submit", actorRole: "Requester", data: { Description: "Chairs", "Cost Center": "CC-100", Amount: amount } }, ...approvers.map((r) => ({ name: "approve", actorRole: r }))],
    assertions: [],
    ...extra,
  };
}

const label = (doc: WeaveSpecDocument, wf: string, id: string | null) => doc.workflows.find((w) => w.id === wf)?.states.find((s) => s.id === id)?.label;

describe("WeaveLab", () => {
  it("runs a scenario step by step, labels the result as simulated, and reports the path and coverage", () => {
    const run = simulate(f.doc, scenario("60000", ["Supervisor", "Finance"]));
    expect(run.simulated).toBe(true);
    expect(run.notice).toBe(SIMULATED_NOTICE);
    expect(run.issues).toEqual([]);
    expect(run.steps.map((s) => [s.step, s.event, s.actorRole, s.accepted])).toEqual([
      [1, "submit", "Requester", true],
      [2, "approve", "Supervisor", true],
      [3, "approve", "Finance", true],
    ]);
    expect(label(f.doc, f.workflowId, run.finalState)).toBe("Approved");
    expect(run.finalStatus).toBe("completed");
    expect(run.path.map((id) => label(f.doc, f.workflowId, id))).toEqual(["Start", "Submit Purchase Request", "Check the request", "Check Budget", "Supervisor approval", "Needs Finance approval?", "Finance approval", "Needs Director approval?", "Reserve Budget Remaining", "Tell the requester", "Approved"]);
    const w = f.doc.workflows.find((x) => x.id === f.workflowId)!;
    expect(run.coverage.visitedStates).toEqual(w.states.filter((s) => run.path.includes(s.id)).map((s) => s.id));
    expect(run.coverage.untakenTransitions.length + run.coverage.takenTransitions.length).toBe(w.transitions.length);
    expect(run.coverage.unreachableStates).toEqual([]);
    // Each step shows the records after it, including the simulated budget after the reservation.
    const budget = run.steps[2]!.records[f.budgetEntityId]!.find((r) => r.id === "b1");
    expect(budget?.Remaining).toBe("740000");
    expect(run.notifications.map((n) => n.message)).toEqual(["Your purchase request was approved."]);
    // The rule evaluations are visible for the automatic steps.
    expect(run.steps[1]!.log.flatMap((h) => h.evaluations).some((e) => e.rules.some((r) => r.ruleId === f.ids.finance && r.result === true))).toBe(true);
  });

  it("shows a refused event, keeps going, and evaluates assertions on the final state and field values without coercion", () => {
    const final = f.doc.workflows.find((w) => w.id === f.workflowId)!.states.find((s) => s.label === "Approved")!.id;
    const run = simulate(
      f.doc,
      scenario("1000", ["Finance", "Supervisor"], {
        assertions: [
          { id: "a1", kind: "finalState", expected: final },
          { id: "a2", kind: "fieldValue", field: "Amount", expected: "1000" },
          { id: "a3", kind: "fieldValue", field: "Amount", expected: 1000 },
        ],
      }),
    );
    expect(run.steps[1]).toMatchObject({ accepted: false, code: "ROLE_NOT_PERMITTED" });
    expect(run.steps[2]).toMatchObject({ accepted: true });
    expect(run.assertions.map((a) => [a.id, a.result, a.actual])).toEqual([
      ["a1", "pass", final],
      ["a2", "pass", "1000"],
      ["a3", "fail", "1000"],
    ]);
  });

  it("does not start a run that references what the draft does not have (Requirement 19.7)", () => {
    const bad = scenario("100", ["Supervisor"], {
      events: [{ name: "submit", actorRole: "Requester", data: { Colour: "red" } }, { name: "launch", actorRole: "Supervisor" }],
      initialRecords: { "ent-nowhere": [] },
      assertions: [{ id: "a1", kind: "finalState", expected: "no-such-state" }],
    });
    const run = simulate(f.doc, bad);
    expect(run.started).toBe(false);
    expect(run.steps).toEqual([]);
    expect(run.issues.map((i) => `${i.code} ${i.path}`)).toEqual([
      "DANGLING_REFERENCE $.scenario.events[0].data.Colour",
      "DANGLING_REFERENCE $.scenario.events[1].name",
      "DANGLING_REFERENCE $.scenario.initialRecords.ent-nowhere",
      "DANGLING_REFERENCE $.scenario.assertions[0].expected",
    ]);
    expect(run.assertions.every((a) => a.result === "not evaluated")).toBe(true);
  });

  it("stops at a guard evaluation error and reports every assertion as not evaluated (Requirement 19.8)", () => {
    const w = simpleFlow();
    w.transitions[2] = { ...w.transitions[2]!, guard: "event.code == 1" };
    w.transitions.push(tr("approve", "rejected", "approve", { priority: 2, guard: "event.code == 2" }));
    const doc = docWith(w);
    const run = simulate(doc, {
      id: "sc",
      workflowId: "wf-simple",
      now: "2026-01-01",
      initialRecords: {},
      events: [{ name: "submit", actorRole: "Requester", data: { Amount: "5" } }, { name: "approve", actorRole: "Manager" }, { name: "approve", actorRole: "Manager" }],
      assertions: [{ id: "a", kind: "finalState", expected: "done" }],
    });
    expect(run.stopped).toEqual({ step: 2, code: "UNKNOWN_FIELD", transitionId: w.transitions[2]!.id });
    expect(run.steps).toHaveLength(2);
    expect(run.assertions[0]?.result).toBe("not evaluated");
  });

  it("replays identically, compares scenarios, and exports results marked as simulated", () => {
    const a = simulate(f.doc, scenario("40000", ["Supervisor"]));
    expect(simulate(f.doc, scenario("40000", ["Supervisor"]))).toEqual(a);
    const b = simulate(f.doc, scenario("40000.01", ["Supervisor"]));
    const c = simulate(f.doc, scenario("50000", ["Supervisor"]));
    expect(compareRuns(a, b).sameOutcome).toBe(true);
    const diff = compareRuns(a, c);
    expect(diff.sameOutcome).toBe(false);
    expect(diff.firstDifference).toBe(2);
    const text = exportRuns([a, c]);
    expect(JSON.parse(text)).toMatchObject({ format: "schemweave-simulation-results", simulated: true, notice: SIMULATED_NOTICE });
  });

  it("never changes the draft it runs on, whatever the scenario", () => {
    const frozen = deepFreeze(structuredClone(f.doc));
    const before = serializeWeaveSpec(frozen);
    fc.assert(
      fc.property(fc.constantFrom("0", "1", "49999.99", "50000", "500000.01", "x"), fc.array(fc.constantFrom("Supervisor", "Finance", "Director", "Requester"), { maxLength: 4 }), (amount, roles) => {
        simulate(frozen, { ...scenario(amount, roles), id: "sc-prop" });
        expect(serializeWeaveSpec(frozen)).toBe(before);
      }),
      { numRuns: 100 },
    );
  });

  it("refuses to save a scenario with no events or more than 1,000, and leaves the saved one as it was", () => {
    const good = scenario("100", ["Supervisor"]);
    const saved = saveScenario(f.doc, good);
    if (!saved.ok) throw new Error("save");
    const none = saveScenario(saved.doc, { ...good, events: [] });
    expect(none).toEqual({ ok: false, issues: [{ code: "INVALID_EVENT_COUNT", path: `simulationScenarios[${saved.index}].events`, message: "a scenario needs 1 to 1,000 events; this one has 0" }] });
    const many = saveScenario(saved.doc, { ...good, events: Array.from({ length: 1001 }, () => ({ name: "approve" })) });
    expect(many.ok).toBe(false);
    expect(saved.doc.simulationScenarios.find((s) => s.id === good.id)?.events).toHaveLength(2);
  });
});
