import { describe, expect, it } from "vitest";
import { step } from "../../../../src/core/workflow/interpreter";
import type { RecordStore } from "../../../../src/core/workflow/types";
import { expectCoverage } from "../../../support/coverage";
import { NOW, makeWorkflow } from "../../../support/workflow";

expectCoverage("ACTION_FAILED", "workflowRejection");

describe("ACTION_FAILED", () => {
  const set = (field: string, value: number) => ({ name: "setField", params: { entityId: "e", recordId: "r1", field, value } });

  it("rolls back earlier actions and runs none after the failed one", () => {
    const store: RecordStore = { e: [{ id: "r1", n: 1 }] };
    const wf = makeWorkflow([
      {
        id: "t1",
        event: "go",
        from: "a",
        to: "b",
        actions: [
          set("n", 2),
          { name: "setField", params: { entityId: "e", recordId: "missing", field: "n", value: 3 } },
          set("n", 4),
        ],
      },
    ]);
    const before = structuredClone(store);
    const r = step(wf, "a", store, { name: "go" }, NOW);
    expect(r.accepted).toBe(false);
    if (!r.accepted) {
      expect(r.reasonCode).toBe("ACTION_FAILED");
      expect(r.failedAction).toBe("setField");
      expect(r.state).toBe("a");
      expect(r.store).toEqual(before);
      expect(r.log.invokedActions).toEqual([]);
    }
    expect(store).toEqual(before);
  });

  it("treats a known action with bad parameters as ACTION_FAILED, not UNKNOWN_ACTION", () => {
    const wf = makeWorkflow([{ id: "t1", event: "go", from: "a", to: "b", actions: [{ name: "createRecord", params: { entityId: 5 } }] }]);
    const r = step(wf, "a", {}, { name: "go" }, NOW);
    expect(r.accepted).toBe(false);
    if (!r.accepted) expect(r.reasonCode).toBe("ACTION_FAILED");
  });

  it("fails createRecord on a duplicate record id", () => {
    const wf = makeWorkflow([
      { id: "t1", event: "go", from: "a", to: "b", actions: [{ name: "createRecord", params: { entityId: "e", recordId: "r1", initialFields: {} } }] },
    ]);
    const r = step(wf, "a", { e: [{ id: "r1" }] }, { name: "go" }, NOW);
    expect(r.accepted).toBe(false);
    if (!r.accepted) expect(r.reasonCode).toBe("ACTION_FAILED");
  });
});
