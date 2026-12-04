import { describe, expect, it } from "vitest";
import { run, step } from "../../../src/core/workflow/interpreter";
import type { RecordStore } from "../../../src/core/workflow/types";
import { NOW, makeWorkflow } from "../../support/workflow";

describe("workflow interpreter", () => {
  it("fires a guard-less transition and logs it", () => {
    const wf = makeWorkflow([{ id: "t1", event: "go", from: "a", to: "b" }]);
    const r = step(wf, "a", {}, { name: "go" }, NOW);
    expect(r.accepted).toBe(true);
    if (r.accepted) {
      expect(r.state).toBe("b");
      expect(r.log).toEqual({
        eventName: "go",
        sourceState: "a",
        enabledTransitionIds: ["t1"],
        selectedTransitionId: "t1",
        targetState: "b",
        invokedActions: [],
        guardErrors: [],
        outcome: "accepted",
        reasonCode: null,
      });
    }
  });

  it("records a guard error and skips that transition", () => {
    const wf = makeWorkflow([
      { id: "bad", event: "go", from: "a", to: "b", guard: "missing > 1", priority: 0 },
      { id: "good", event: "go", from: "a", to: "c", guard: "event.amount > 1", priority: 5 },
    ]);
    const r = step(wf, "a", {}, { name: "go", data: { amount: 10 } }, NOW);
    expect(r.accepted).toBe(true);
    if (r.accepted) {
      expect(r.state).toBe("c");
      expect(r.log.guardErrors).toEqual([{ transitionId: "bad", code: "UNKNOWN_FIELD" }]);
      expect(r.log.enabledTransitionIds).toEqual(["good"]);
    }
  });

  it("treats a non-boolean guard result as a guard error", () => {
    const wf = makeWorkflow([{ id: "t1", event: "go", from: "a", to: "b", guard: "1 + 1" }]);
    const r = step(wf, "a", {}, { name: "go" }, NOW);
    expect(r.accepted).toBe(false);
    expect(r.log.guardErrors).toEqual([{ transitionId: "t1", code: "TYPE_MISMATCH" }]);
  });

  it("exposes now, state and event fields to guards", () => {
    const wf = makeWorkflow([
      { id: "t1", event: "go", from: "a", to: "b", guard: 'state == "a" and event.name == "go" and now == @2026-01-15' },
    ]);
    expect(step(wf, "a", {}, { name: "go" }, NOW).accepted).toBe(true);
  });

  it("selects the lowest priority, then declaration order, and logs every enabled id", () => {
    const wf = makeWorkflow([
      { id: "t1", event: "go", from: "a", to: "b", priority: 2 },
      { id: "t2", event: "go", from: "a", to: "c", priority: 1 },
      { id: "t3", event: "go", from: "a", to: "b", priority: 1 },
    ]);
    const r = step(wf, "a", {}, { name: "go" }, NOW);
    expect(r.accepted && r.log.selectedTransitionId).toBe("t2");
    expect(r.log.enabledTransitionIds).toEqual(["t1", "t2", "t3"]);
  });

  it("invokes actions in declared order against a copy and leaves the input store untouched", () => {
    const store: RecordStore = { e: [{ id: "r1", n: 1 }] };
    const wf = makeWorkflow([
      {
        id: "t1",
        event: "go",
        from: "a",
        to: "b",
        actions: [
          { name: "setField", params: { entityId: "e", recordId: "r1", field: "n", value: 2 } },
          { name: "createRecord", params: { entityId: "e", recordId: "r2", initialFields: { n: 3 } } },
          { name: "appendAuditEvent", params: { actionCode: "DONE", subjectId: "r1" } },
        ],
      },
    ]);
    const r = step(wf, "a", store, { name: "go" }, NOW);
    expect(store).toEqual({ e: [{ id: "r1", n: 1 }] });
    expect(r.accepted).toBe(true);
    if (r.accepted) {
      expect(r.log.invokedActions).toEqual(["setField", "createRecord", "appendAuditEvent"]);
      expect(r.store.e).toEqual([
        { id: "r1", n: 2 },
        { n: 3, id: "r2" },
      ]);
      expect(r.store.__auditEvents).toEqual([{ timestamp: "2026-01-15", actor: "workflow", actionCode: "DONE", subjectId: "r1" }]);
    }
  });

  it("runs an event sequence, skipping rejected events", () => {
    const wf = makeWorkflow([
      { id: "t1", event: "go", from: "a", to: "b" },
      { id: "t2", event: "go", from: "b", to: "c" },
    ]);
    const result = run(wf, "a", {}, [{ name: "go" }, { name: "nope" }, { name: "go" }], NOW);
    expect(result.finalState).toBe("c");
    expect(result.log.map((l) => l.outcome)).toEqual(["accepted", "rejected", "accepted"]);
  });

  it("contains no wall-clock or random values in the log", () => {
    const wf = makeWorkflow([{ id: "t1", event: "go", from: "a", to: "b", actions: [{ name: "appendAuditEvent", params: { actionCode: "X", subjectId: "s" } }] }]);
    const a = run(wf, "a", {}, [{ name: "go" }], NOW);
    const b = run(wf, "a", {}, [{ name: "go" }], NOW);
    expect(a).toEqual(b);
  });
});
