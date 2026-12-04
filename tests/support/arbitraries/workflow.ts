import fc from "fast-check";
import type { Workflow } from "../../../src/core/weavespec/schema";
import type { RecordStore, WorkflowEvent } from "../../../src/core/workflow/types";

const EVENTS = ["e1", "e2", "e3"];
const GUARDS = [undefined, undefined, "event.n > 2", "event.n <= 2", 'state == "s0"', "missing > 1", "1 +", "event.n % 2 == 0"];

const action = fc.oneof(
  { weight: 3, arbitrary: fc.constant({ name: "appendAuditEvent", params: { actionCode: "T", subjectId: "s" } }) },
  { weight: 2, arbitrary: fc.integer({ min: 0, max: 9 }).map((value) => ({ name: "setField", params: { entityId: "e", recordId: "r1", field: "n", value } })) },
  { weight: 1, arbitrary: fc.constant({ name: "setField", params: { entityId: "e", recordId: "nope", field: "n", value: 1 } }) },
  { weight: 1, arbitrary: fc.integer({ min: 0, max: 5 }).map((i) => ({ name: "createRecord", params: { entityId: "e", recordId: `new-${i}`, initialFields: { n: i } } })) },
  { weight: 1, arbitrary: fc.constant({ name: "createRecord", params: { entityId: "e", recordId: "r1", initialFields: {} } }) },
  { weight: 1, arbitrary: fc.constant({ name: "launchMissiles", params: {} }) },
);

/** Valid by construction: states s0..sN (s0 initial), transitions between declared states. */
export function arbitraryWorkflow(): fc.Arbitrary<Workflow> {
  return fc
    .tuple(
      fc.integer({ min: 1, max: 4 }),
      fc.array(
        fc.record({
          event: fc.constantFrom(...EVENTS),
          from: fc.nat(3),
          to: fc.nat(3),
          priority: fc.integer({ min: 0, max: 3 }),
          guard: fc.constantFrom(...GUARDS),
          actions: fc.array(action, { maxLength: 3 }),
        }),
        { maxLength: 8 },
      ),
    )
    .map(([stateCount, transitions]) => ({
      id: "wf",
      name: "Generated",
      states: Array.from({ length: stateCount }, (_, i) => ({ id: `s${i}`, label: `S${i}`, isInitial: i === 0, isFinal: false })),
      transitions: transitions.map((t, i) => ({
        id: `t${i}`,
        event: t.event,
        from: `s${t.from % stateCount}`,
        to: `s${t.to % stateCount}`,
        priority: t.priority,
        actions: t.actions,
        ...(t.guard !== undefined ? { guard: t.guard } : {}),
      })),
    }));
}

export function arbitraryEventSequence(_workflow?: Workflow): fc.Arbitrary<WorkflowEvent[]> {
  void _workflow;
  return fc.array(
    fc.record({ name: fc.constantFrom(...EVENTS, "unmatched"), data: fc.record({ n: fc.integer({ min: 0, max: 5 }) }) }),
    { maxLength: 12 },
  );
}

export function arbitraryRecordStore(): fc.Arbitrary<RecordStore> {
  return fc.oneof(
    fc.constant<RecordStore>({}),
    fc
      .array(fc.integer({ min: 0, max: 9 }), { minLength: 1, maxLength: 3 })
      .map((ns): RecordStore => ({ e: ns.map((n, i) => ({ id: `r${i + 1}`, n })) })),
  );
}
