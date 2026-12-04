import { describe, expect, it } from "vitest";
import { step } from "../../../../src/core/workflow/interpreter";
import type { RecordStore } from "../../../../src/core/workflow/types";
import { expectCoverage } from "../../../support/coverage";
import { NOW, makeWorkflow } from "../../../support/workflow";

expectCoverage("UNKNOWN_ACTION", "workflowRejection");

describe("UNKNOWN_ACTION (workflow rejection)", () => {
  it("invokes none of the actions when one name is outside the catalog and changes nothing", () => {
    const store: RecordStore = { e: [{ id: "r1", n: 1 }] };
    const wf = makeWorkflow([
      {
        id: "t1",
        event: "go",
        from: "a",
        to: "b",
        actions: [
          { name: "setField", params: { entityId: "e", recordId: "r1", field: "n", value: 99 } },
          { name: "launchMissiles", params: {} },
        ],
      },
    ]);
    const before = structuredClone(store);
    const r = step(wf, "a", store, { name: "go" }, NOW);
    expect(r.accepted).toBe(false);
    if (!r.accepted) {
      expect(r.reasonCode).toBe("UNKNOWN_ACTION");
      expect(r.state).toBe("a");
      expect(r.store).toEqual(before);
      expect(r.log.invokedActions).toEqual([]);
      expect(r.log.selectedTransitionId).toBe("t1");
    }
    expect(store).toEqual(before);
  });
});
