import { describe, expect, it } from "vitest";
import { checkMatrix } from "../../../scripts/lib/featureMatrix";
import { expectCoverage } from "../../support/coverage";
import { row } from "../matrix";

expectCoverage("DUPLICATE_REQUIREMENT_ID", "validation");

describe("DUPLICATE_REQUIREMENT_ID", () => {
  it("flags every occurrence after the first", () => {
    const issues = checkMatrix([row(), row({ module: "Other" }), row({ requirementId: "SW-SPEC-002" }), row()]);
    expect(issues.filter((i) => i.code === "DUPLICATE_REQUIREMENT_ID")).toHaveLength(2);
    expect(issues.every((i) => i.severity === "error")).toBe(true);
  });

  it("reports nothing for unique ids", () => {
    expect(checkMatrix([row(), row({ requirementId: "SW-SPEC-002" })])).toEqual([]);
  });
});
