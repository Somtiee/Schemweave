import { describe, expect, it } from "vitest";
import { validate } from "../../../../src/core/weavespec/validate";
import { loadFixture } from "../../../support/docs";
import { expectCoverage } from "../../../support/coverage";

expectCoverage("UNKNOWN_ACTION", "validation");

describe("UNKNOWN_ACTION (validation)", () => {
  it("flags an action name outside the catalog at the name path", () => {
    const doc = loadFixture();
    doc.workflows[0]!.transitions[0]!.actions.push({ name: "launchMissiles", params: {} });
    const issues = validate(doc).issues.filter((i) => i.code === "UNKNOWN_ACTION");
    expect(issues).toEqual([
      expect.objectContaining({ severity: "error", path: "workflows[0].transitions[0].actions[0].name" }),
    ]);
  });

  it("accepts the catalogued actions in the fixture", () => {
    expect(validate(loadFixture()).issues.filter((i) => i.code === "UNKNOWN_ACTION")).toEqual([]);
  });
});
