import { describe, expect, it } from "vitest";
import { checkMatrix } from "../../../scripts/lib/featureMatrix";
import { expectCoverage } from "../../support/coverage";
import { row } from "../matrix";

expectCoverage("MISSING_TEST_REFERENCE", "validation");

describe("MISSING_TEST_REFERENCE", () => {
  it("flags verified and implemented rows without a reference", () => {
    for (const status of ["verified", "implemented"]) {
      const issues = checkMatrix([row({ status })]);
      expect(issues.map((i) => i.code)).toEqual(["MISSING_TEST_REFERENCE"]);
    }
  });

  it("accepts a reference, and allows planned or in-progress rows without one", () => {
    expect(checkMatrix([row({ status: "verified", testReference: "tests/core/x.test.ts" })])).toEqual([]);
    expect(checkMatrix([row({ status: "planned" }), row({ requirementId: "SW-SPEC-002", status: "in-progress" })])).toEqual([]);
  });
});
