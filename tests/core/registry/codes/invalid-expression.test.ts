import { describe, expect, it } from "vitest";
import { validate } from "../../../../src/core/weavespec/validate";
import { arbitraryValidDocument } from "../../../support/arbitraries/weaveSpec";
import { fc } from "../../../support/fc-config";
import { expectCoverage } from "../../../support/coverage";
import { loadFixture } from "../../../support/docs";

expectCoverage("INVALID_EXPRESSION", "validation");

describe("INVALID_EXPRESSION", () => {
  it("flags a syntactically invalid guard at the guard path", () => {
    const doc = loadFixture();
    doc.workflows[0]!.transitions[0]!.guard = "amount >";
    const issues = validate(doc).issues.filter((i) => i.code === "INVALID_EXPRESSION");
    expect(issues).toEqual([expect.objectContaining({ severity: "error", path: "workflows[0].transitions[0].guard" })]);
    expect(issues[0]!.message).toContain("SYNTAX_ERROR");
  });

  it("flags a rule expression that exceeds a limit at the expression path", () => {
    const doc = loadFixture();
    doc.businessRules[0]!.expression = "-".repeat(40) + "1";
    const issues = validate(doc).issues.filter((i) => i.code === "INVALID_EXPRESSION");
    expect(issues).toEqual([expect.objectContaining({ path: "businessRules[0].expression" })]);
    expect(issues[0]!.message).toContain("LIMIT_EXCEEDED");
  });

  it("treats an empty guard as invalid", () => {
    const doc = loadFixture();
    doc.workflows[0]!.transitions[0]!.guard = "";
    expect(validate(doc).issues.some((i) => i.code === "INVALID_EXPRESSION")).toBe(true);
  });

  it("accepts the fixture and every valid-by-construction document", () => {
    expect(validate(loadFixture()).issues.filter((i) => i.code === "INVALID_EXPRESSION")).toEqual([]);
    fc.assert(
      fc.property(arbitraryValidDocument(), (doc) => {
        expect(validate(doc).issues.filter((i) => i.severity === "error")).toEqual([]);
      }),
    );
  });
});
