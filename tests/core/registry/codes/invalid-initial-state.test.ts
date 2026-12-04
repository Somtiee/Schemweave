import { describe, expect, it } from "vitest";
import { validate } from "../../../../src/core/weavespec/validate";
import { loadFixture } from "../../../support/docs";
import { expectCoverage } from "../../../support/coverage";

expectCoverage("INVALID_INITIAL_STATE", "validation");

const initial = (doc: ReturnType<typeof loadFixture>) =>
  validate(doc).issues.filter((i) => i.code === "INVALID_INITIAL_STATE");

describe("INVALID_INITIAL_STATE", () => {
  it("flags zero initial states", () => {
    const doc = loadFixture();
    doc.workflows[0]!.states.forEach((s) => (s.isInitial = false));
    expect(initial(doc)).toHaveLength(1);
    expect(initial(doc)[0]).toMatchObject({ severity: "error", path: "workflows[0]" });
  });

  it("flags two initial states", () => {
    const doc = loadFixture();
    doc.workflows[0]!.states[1]!.isInitial = true;
    expect(initial(doc)).toHaveLength(1);
  });

  it("accepts exactly one initial state", () => {
    expect(initial(loadFixture())).toEqual([]);
  });

  it("makes valid false if and only if an error issue exists", () => {
    const doc = loadFixture();
    expect(validate(doc).valid).toBe(true);
    doc.workflows[0]!.states[0]!.isInitial = false;
    const result = validate(doc);
    expect(result.valid).toBe(false);
    expect(result.issues.some((i) => i.severity === "error")).toBe(true);
  });
});
