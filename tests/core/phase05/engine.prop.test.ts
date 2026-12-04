import { beforeAll, describe, expect, it } from "vitest";
import { fc } from "../../support/fc-config";
import { compileFlow, type CompiledFlow } from "../../../src/core/flow/compile";
import { applyEvent, recordOf, startInstance, type EventOutcome, type Instance } from "../../../src/core/flow/engine";
import { KINDS, isAutomatic, isFinalNode, nodeClassOf } from "../../../src/core/flow/kinds";
import * as D from "../../../src/core/numeric/decimal";
import { roleKey } from "../../../src/core/rules/compile";
import type { WeaveSpecDocument, Workflow, WorkflowNodeKind } from "../../../src/core/weavespec/schema";
import { expectCoverage } from "../../support/coverage";
import { budgets, compiled, flagship, type Flagship } from "./support";

expectCoverage("AUTO_STEP_LIMIT_EXCEEDED", "workflowRejection");
expectCoverage("WORKFLOW_NOT_EXECUTABLE", "workflowRejection");

const NOW = "2026-03-10T10:00:00.000Z";
let f: Flagship;
let flow: CompiledFlow;
let refs: ReturnType<typeof budgets>;

beforeAll(async () => {
  f = await flagship();
  flow = compiled(f.doc, f.workflowId);
  refs = budgets(f.budgetEntityId);
}, 60_000);

const ROLES = ["Requester", "Supervisor", "Finance", "Director", "Auditor", ""];
const EVENTS = ["submit", "approve", "reject", "return", "resubmit", "withdraw", "bogus"];
const CENTERS = ["CC-100", "CC-200", "CC-300", "CC-400", "CC-500", "CC-600", "CC-999"];
const arbAmount = fc.oneof(
  fc.constantFrom("0", "0.01", "49999.99", "50000", "50000.01", "499999.99", "500000", "500000.01", "1000000", "-1", "abc"),
  fc.integer({ min: -5, max: 900_000 }).map(String),
  fc.tuple(fc.integer({ min: 0, max: 600_000 }), fc.integer({ min: 0, max: 99 })).map(([a, c]) => `${a}.${String(c).padStart(2, "0")}`),
);
const arbEvent = fc.record({
  name: fc.constantFrom(...EVENTS),
  role: fc.constantFrom(...ROLES),
  amount: arbAmount,
  center: fc.constantFrom(...CENTERS),
});

function start(amount: string, center: string, id = "p"): EventOutcome {
  return startInstance(flow, { instanceId: `i-${id}`, recordId: `r-${id}`, version: null, submission: { eventId: `s-${id}`, name: "submit", actorRole: "Requester", data: { Description: "x", "Cost Center": center, Amount: amount } } }, { now: NOW, references: refs });
}

function drive(instance: Instance, events: Array<{ name: string; role: string; amount: string; center: string }>, check: (before: Instance, out: EventOutcome) => void): Instance {
  let current = instance;
  events.forEach((e, i) => {
    const data = e.name === "resubmit" || e.name === "submit" ? { Amount: e.amount, "Cost Center": e.center } : undefined;
    const out = applyEvent(flow, current, { eventId: `e-${i}`, name: e.name, actorRole: e.role, ...(data ? { data } : {}) }, { now: NOW, references: refs });
    check(current, out);
    if (out.ok) current = out.instance;
  });
  return current;
}

const amountOf = (i: Instance) => D.parseDecimal(String(recordOf(i)?.Amount ?? "")) as D.Decimal;

describe("WeaveFlow runtime properties", () => {
  it("rejects an action from any role but the one the node waits for, within the declared execution context", () => {
    fc.assert(
      fc.property(arbAmount.filter((a) => !Number.isNaN(Number(a)) && Number(a) > 0 && Number(a) < 45_000), fc.string({ maxLength: 20 }), fc.constantFrom("approve", "reject", "return"), (amount, role, name) => {
        const s = start(amount, "CC-100");
        if (!s.ok) return;
        const node = flow.states.get(s.instance.state)!;
        fc.pre(node.kind === "approval" && node.role !== undefined && role.trim().toLowerCase() !== node.role.toLowerCase());
        const out = applyEvent(flow, s.instance, { eventId: "x", name, actorRole: role }, { now: NOW, references: refs });
        expect(out).toMatchObject({ ok: false, code: "ROLE_NOT_PERMITTED" });
        expect(out.instance).toBe(s.instance);
      }),
    );
  });

  it("never reaches an undeclared or automatic state; a finished instance stays finished; completion implies exactly the required approvals", () => {
    fc.assert(
      fc.property(arbAmount, fc.constantFrom(...CENTERS), fc.array(arbEvent, { maxLength: 14 }), (amount, center, events) => {
        const s = start(amount, center);
        if (!s.ok) {
          expect(["INVALID_INPUT"]).toContain(s.code);
          return;
        }
        let finished: Instance["status"] | null = null;
        const final = drive(s.instance, events, (before, out) => {
          const inst = out.ok ? out.instance : out.instance;
          const node = flow.states.get(inst.state);
          expect(node, inst.state).toBeDefined();
          expect(isAutomatic(node!)).toBe(false);
          expect(inst.status === "active").toBe(!isFinalNode(node!));
          if (!out.ok) expect(out.instance).toBe(before);
          if (before.status !== "active") {
            expect(out).toMatchObject({ ok: false, code: "INSTANCE_NOT_ACTIVE" });
          }
          if (finished) expect(inst.status).toBe(finished);
          if (inst.status !== "active") finished = inst.status;
        });
        if (final.status === "completed") {
          const a = amountOf(final);
          expect(final.approvals[roleKey("Supervisor")]).toBe(true);
          expect(final.approvals[roleKey("Finance")] === true).toBe(D.cmp(a, D.parseDecimal("50000") as D.Decimal) >= 0);
          expect(final.approvals[roleKey("Director")] === true).toBe(D.cmp(a, D.parseDecimal("500000") as D.Decimal) > 0);
          expect(D.cmp(a, D.parseDecimal("0") as D.Decimal)).toBe(1);
        }
      }),
    );
  });

  it("completes any valid request once each waiting approver approves, with exactly the approvals its amount requires", () => {
    fc.assert(
      fc.property(fc.tuple(fc.integer({ min: 0, max: 799_999 }), fc.integer({ min: 1, max: 99 })).map(([a, c]) => `${a}.${String(c).padStart(2, "0")}`), (amount) => {
        const s = start(amount, "CC-100");
        if (!s.ok) throw new Error(s.message);
        let inst = s.instance;
        const approvers: string[] = [];
        while (inst.status === "active") {
          const node = flow.states.get(inst.state)!;
          expect(node.kind).toBe("approval");
          const out = applyEvent(flow, inst, { eventId: `a-${approvers.length}`, name: "approve", actorRole: node.role! }, { now: NOW, references: refs });
          if (!out.ok) throw new Error(out.message);
          approvers.push(node.role!);
          inst = out.instance;
        }
        const a = amountOf(inst);
        const expected = ["Supervisor", ...(D.cmp(a, D.parseDecimal("50000")!) >= 0 ? ["Finance"] : []), ...(D.cmp(a, D.parseDecimal("500000")!) > 0 ? ["Director"] : [])];
        expect(inst.status).toBe("completed");
        expect(approvers).toEqual(expected);
      }),
    );
  });

  it("processes a repeated event id once: the second time is a duplicate with no effect", () => {
    fc.assert(
      fc.property(arbAmount, arbEvent, (amount, e) => {
        const s = start(amount, "CC-100");
        if (!s.ok) return;
        const event = { eventId: "dup", name: e.name, actorRole: e.role, ...(e.name === "resubmit" ? { data: { Amount: e.amount } } : {}) };
        const first = applyEvent(flow, s.instance, event, { now: NOW, references: refs });
        if (!first.ok) return;
        const second = applyEvent(flow, first.instance, event, { now: NOW, references: refs });
        expect(second).toEqual({ ok: true, duplicate: true, instance: first.instance, steps: [], effects: { created: [], updated: [], notifications: [], audit: [] } });
      }),
    );
  });

  it("is deterministic: the same instance, events and now give deeply equal outcomes", () => {
    fc.assert(
      fc.property(arbAmount, fc.constantFrom(...CENTERS), fc.array(arbEvent, { maxLength: 8 }), (amount, center, events) => {
        const run = () => {
          const outs: EventOutcome[] = [];
          const s = start(amount, center);
          outs.push(s);
          if (s.ok) drive(s.instance, events, (_b, out) => outs.push(out));
          return outs;
        };
        expect(run()).toEqual(run());
      }),
    );
  });

  it("never executes a rule that is not approved: the workflow compiles only when every rule it names is executable", () => {
    const referenced = [...new Set(f.doc.workflows.find((w) => w.id === f.workflowId)!.transitions.flatMap((t) => t.ruleIds ?? []))];
    fc.assert(
      fc.property(fc.array(fc.constantFrom("approved", "candidate", "rejected", "unacknowledged"), { minLength: referenced.length, maxLength: referenced.length }), (statuses) => {
        const doc: WeaveSpecDocument = structuredClone(f.doc);
        referenced.forEach((id, i) => {
          const r = doc.businessRules.find((x) => x.id === id)!;
          const s = statuses[i]!;
          if (s === "unacknowledged") {
            if (r.details) r.details = { ...r.details, critical: true, approval: { actor: "t", at: NOW, criticalAcknowledged: false } };
          } else r.status = s as "approved" | "candidate" | "rejected";
        });
        const runnable = statuses.every((s) => s === "approved");
        const result = compileFlow(doc, f.workflowId);
        expect(result.ok).toBe(runnable);
        if (!result.ok) expect(result.issues.map((i) => i.code)).toContain("RULE_NOT_EXECUTABLE");
      }),
    );
  });
});

describe("termination: the engine terminates or pauses safely even on a graph the analyzer would refuse", () => {
  const KIND_SET: WorkflowNodeKind[] = ["branch", "notify", "update-record", "wait", "approval", "completion", "rejection"];
  const arbGraph = fc
    .record({
      kinds: fc.array(fc.constantFrom(...KIND_SET), { minLength: 1, maxLength: 6 }),
      edges: fc.array(fc.record({ from: fc.nat(6), to: fc.nat(6), event: fc.constantFrom("auto", "approve", "continue"), guard: fc.option(fc.constantFrom("amount > 10", "amount <= 10", "unknownField > 1", "1 / 0 == 1"), { nil: undefined }) }), { maxLength: 14 }),
      visits: fc.option(fc.integer({ min: 1, max: 3 }), { nil: undefined }),
    })
    .map(({ kinds, edges, visits }): Workflow => {
      const states = [{ id: "s0", label: "s0", isInitial: true, isFinal: false, kind: "start" as const }, ...kinds.map((k, i) => ({ id: `s${i + 1}`, label: `s${i + 1}`, isInitial: false, isFinal: KINDS[k].nodeClass === "final", kind: k, ...(k === "approval" ? { role: "Manager" } : {}), ...(k === "notify" ? { role: "Manager", message: "hi" } : {}), ...(visits && i === 0 ? { maxVisits: visits } : {}) }))];
      const n = states.length;
      return {
        id: "wf-random",
        name: "Random",
        entityId: "ent-request",
        states,
        transitions: [{ id: "t-start", from: "s0", to: "s1", event: "auto", priority: 0, actions: [] }, ...edges.map((e, i) => ({ id: `t${i}`, from: `s${e.from % n}`, to: `s${e.to % n}`, event: e.event, priority: i, actions: [], ...(e.guard ? { guard: e.guard } : {}) }))],
      };
    });

  it("returns, never throws, and leaves the instance in a waiting or final node, or refuses with a typed code", async () => {
    const { baseDoc } = await import("./build");
    const { parseExpression } = await import("../../../src/core/expression/parser");
    fc.assert(
      fc.property(arbGraph, fc.array(fc.constantFrom("approve", "continue", "submit"), { maxLength: 6 }), (workflow, events) => {
        const doc = baseDoc();
        doc.workflows.push(workflow);
        // Built directly, bypassing the analyzer, as if a defect had let this graph through.
        const flowX: CompiledFlow = {
          doc,
          workflow,
          entity: doc.entities.find((e) => e.id === "ent-request")!,
          links: [],
          states: new Map(workflow.states.map((s) => [s.id, s])),
          rules: new Map(),
          guards: new Map(workflow.transitions.filter((t) => t.guard).map((t) => [t.id, (parseExpression(t.guard!) as { ok: true; ast: never }).ast])),
          warnings: [],
        };
        const s = startInstance(flowX, { instanceId: "i", recordId: "r", version: null }, { now: NOW, references: {} });
        if (!s.ok) {
          expect(["AUTO_STEP_LIMIT_EXCEEDED", "NO_ENABLED_TRANSITION", "LOOP_LIMIT_EXCEEDED", "ACTION_FAILED", "WORKFLOW_NOT_EXECUTABLE"]).toContain(s.code);
          return;
        }
        let inst = s.instance;
        for (const [i, name] of events.entries()) {
          const node = flowX.states.get(inst.state)!;
          expect(nodeClassOf(node)).not.toBe("automatic");
          const out = applyEvent(flowX, inst, { eventId: `e${i}`, name, actorRole: "Manager" }, { now: NOW, references: {} });
          if (out.ok) inst = out.instance;
          else expect(out.instance).toBe(inst);
        }
        expect(nodeClassOf(flowX.states.get(inst.state)!)).not.toBe("automatic");
      }),
    );
  });

  it("stops an automatic loop at the step limit with AUTO_STEP_LIMIT_EXCEEDED, and the analyzer refuses that graph", async () => {
    const { baseDoc } = await import("./build");
    const doc = baseDoc();
    const workflow: Workflow = {
      id: "wf-spin",
      name: "Spin",
      entityId: "ent-request",
      states: [
        { id: "s0", label: "s0", isInitial: true, isFinal: false, kind: "start" },
        { id: "a", label: "a", isInitial: false, isFinal: false, kind: "branch" },
        { id: "b", label: "b", isInitial: false, isFinal: false, kind: "branch" },
        { id: "end", label: "end", isInitial: false, isFinal: true, kind: "end" },
      ],
      transitions: [
        { id: "t0", from: "s0", to: "a", event: "auto", priority: 0, actions: [] },
        { id: "t1", from: "a", to: "b", event: "auto", priority: 0, actions: [] },
        { id: "t2", from: "b", to: "a", event: "auto", priority: 0, actions: [] },
        { id: "t3", from: "b", to: "end", event: "auto", priority: 1, actions: [] },
      ],
    };
    doc.workflows.push(workflow);
    expect(compileFlow(doc, "wf-spin")).toMatchObject({ ok: false });
    const flowX: CompiledFlow = { doc, workflow, entity: null, links: [], states: new Map(workflow.states.map((s) => [s.id, s])), rules: new Map(), guards: new Map(), warnings: [] };
    expect(startInstance(flowX, { instanceId: "i", recordId: "r", version: null }, { now: NOW, references: {} })).toMatchObject({ ok: false, code: "AUTO_STEP_LIMIT_EXCEEDED" });
    // An instance found in a state its version does not declare is refused, not guessed.
    const s = start("100", "CC-100", "z");
    if (!s.ok) throw new Error("start");
    expect(applyEvent(flow, { ...s.instance, state: "not-a-state" }, { eventId: "q", name: "approve", actorRole: "Supervisor" }, { now: NOW, references: refs })).toMatchObject({ ok: false, code: "WORKFLOW_NOT_EXECUTABLE" });
  });
});
