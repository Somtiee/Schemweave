import { describe, expect, it } from "vitest";
import { step } from "../../../../src/core/workflow/interpreter";
import type { RecordStore } from "../../../../src/core/workflow/types";
import { expectCoverage } from "../../../support/coverage";
import { NOW, makeWorkflow } from "../../../support/workflow";

expectCoverage("NO_ENABLED_TRANSITION", "workflowRejection");

describe("NO_ENABLED_TRANSITION", () => {
  const store: RecordStore = { e: [{ id: "r1", n: 1 }] };

  it("rejects an event that matches no transition, leaving state and store unchanged", () => {
    const wf = makeWorkflow([{ id: "t1", event: "go", from: "a", to: "b" }]);
    const before = structuredClone(store);
    const r = step(wf, "a", store, { name: "other" }, NOW);
    expect(r.accepted).toBe(false);
    if (!r.accepted) {
      expect(r.reasonCode).toBe("NO_ENABLED_TRANSITION");
      expect(r.eventName).toBe("other");
      expect(r.state).toBe("a");
      expect(r.store).toEqual(before);
      expect(r.log.invokedActions).toEqual([]);
    }
    expect(store).toEqual(before);
  });

  it("rejects when the event matches only from another state", () => {
    const wf = makeWorkflow([{ id: "t1", event: "go", from: "b", to: "c" }]);
    const r = step(wf, "a", store, { name: "go" }, NOW);
    expect(r.accepted).toBe(false);
  });

  it("rejects when every guard is false", () => {
    const wf = makeWorkflow([{ id: "t1", event: "go", from: "a", to: "b", guard: "1 > 2" }]);
    const r = step(wf, "a", store, { name: "go" }, NOW);
    expect(r.accepted).toBe(false);
    if (!r.accepted) expect(r.log.guardErrors).toEqual([]);
  });
});
