import { describe, expect, it } from "vitest";
import { fc } from "../../support/fc-config";
import { arbitraryEventSequence, arbitraryRecordStore, arbitraryWorkflow } from "../../support/arbitraries/workflow";
import { run, step } from "../../../src/core/workflow/interpreter";
import { NOW, makeWorkflow } from "../../support/workflow";

const LOG_KEYS = [
  "enabledTransitionIds",
  "eventName",
  "guardErrors",
  "invokedActions",
  "outcome",
  "reasonCode",
  "selectedTransitionId",
  "sourceState",
  "targetState",
];

// Feature: schemweave-platform, Property 23: The Workflow_Interpreter is deterministic
describe("Property 23: the interpreter is deterministic", () => {
  it("produces deeply equal state and logs for identical inputs, with no clock or random values", () => {
    fc.assert(
      fc.property(arbitraryWorkflow(), arbitraryRecordStore(), arbitraryEventSequence(), (wf, store, events) => {
        const a = run(wf, "s0", structuredClone(store), structuredClone(events), NOW);
        const b = run(structuredClone(wf), "s0", structuredClone(store), structuredClone(events), NOW);
        expect(a).toEqual(b);
        for (const entry of a.log) expect(Object.keys(entry).sort()).toEqual(LOG_KEYS);
      }),
    );
  });
});

// Feature: schemweave-platform, Property 24: The interpreter always ends in a declared state
describe("Property 24: the interpreter always ends in a declared state", () => {
  it("stays within the declared states after every event", () => {
    fc.assert(
      fc.property(arbitraryWorkflow(), arbitraryRecordStore(), fc.array(fc.constantFrom("e1", "e2", "e3", "unmatched"), { maxLength: 12 }), (wf, store, names) => {
        const declared = new Set(wf.states.map((s) => s.id));
        let state = "s0";
        let current = store;
        for (const name of names) {
          const r = step(wf, state, current, { name, data: { n: 3 } }, NOW);
          if (r.accepted) {
            state = r.state;
            current = r.store;
          }
          expect(declared.has(state)).toBe(true);
          expect(declared.has(r.state)).toBe(true);
        }
        const final = run(wf, "s0", store, names.map((name) => ({ name, data: { n: 3 } })), NOW);
        expect(declared.has(final.finalState)).toBe(true);
      }),
    );
  });
});

// Feature: schemweave-platform, Property 25: A rejected event changes nothing
describe("Property 25: a rejected event changes nothing", () => {
  it("leaves state and store deeply equal and invokes no action", () => {
    fc.assert(
      fc.property(arbitraryWorkflow(), arbitraryRecordStore(), arbitraryEventSequence(), (wf, store, events) => {
        let state = "s0";
        let current = store;
        for (const event of events) {
          const stateBefore = state;
          const storeBefore = structuredClone(current);
          const r = step(wf, state, current, event, NOW);
          expect(current).toEqual(storeBefore);
          if (r.accepted) {
            state = r.state;
            current = r.store;
          } else {
            expect(r.state).toBe(stateBefore);
            expect(r.store).toEqual(storeBefore);
            expect(r.log.invokedActions).toEqual([]);
            expect(r.log.targetState).toBeNull();
          }
        }
      }),
    );
  });
});

// Feature: schemweave-platform, Property 26: Transition selection honors priority and declaration order
describe("Property 26: transition selection honors priority and declaration order", () => {
  it("selects the lowest priority, first declared on ties", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: -3, max: 3 }), { minLength: 2, maxLength: 8 }), (priorities) => {
        const wf = makeWorkflow(priorities.map((p, i) => ({ id: `t${i}`, event: "go", from: "a", to: i % 2 === 0 ? "b" : "c", priority: p })));
        const min = Math.min(...priorities);
        const expected = `t${priorities.indexOf(min)}`;
        const r = step(wf, "a", {}, { name: "go" }, NOW);
        expect(r.accepted).toBe(true);
        expect(r.log.selectedTransitionId).toBe(expected);
        expect(r.log.enabledTransitionIds).toEqual(priorities.map((_, i) => `t${i}`));
      }),
    );
  });
});

// Feature: schemweave-platform, Property 27: A failed action rolls back the whole transition
describe("Property 27: a failed action rolls back the whole transition", () => {
  it("restores the store and runs nothing after the failing action", () => {
    const good = fc.integer({ min: 0, max: 9 }).map((value) => ({ name: "setField", params: { entityId: "e", recordId: "r1", field: "n", value } }));
    const audit = fc.constant({ name: "appendAuditEvent", params: { actionCode: "AFTER", subjectId: "s" } });
    const failing = fc.constantFrom(
      { name: "setField", params: { entityId: "e", recordId: "ghost", field: "n", value: 1 } },
      { name: "createRecord", params: { entityId: "e", recordId: "r1", initialFields: {} } },
      { name: "createRecord", params: { nope: true } },
    );
    fc.assert(
      fc.property(fc.array(good, { maxLength: 3 }), failing, fc.array(fc.oneof(good, audit), { maxLength: 3 }), (before, bad, after) => {
        const store = { e: [{ id: "r1", n: 0 }] };
        const wf = makeWorkflow([{ id: "t1", event: "go", from: "a", to: "b", actions: [...before, bad, ...after] }]);
        const snapshot = structuredClone(store);
        const r = step(wf, "a", store, { name: "go" }, NOW);
        expect(r.accepted).toBe(false);
        if (!r.accepted) {
          expect(r.reasonCode).toBe("ACTION_FAILED");
          expect(r.failedAction).toBe(bad.name);
          expect(r.state).toBe("a");
          expect(r.store).toEqual(snapshot);
          expect(r.store.__auditEvents).toBeUndefined();
          expect(r.log.invokedActions).toEqual([]);
        }
        expect(store).toEqual(snapshot);
      }),
    );
  });
});
