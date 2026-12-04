import { describe, expect, it } from "vitest";
import { validate } from "../../../../src/core/weavespec/validate";
import { loadFixture } from "../../../support/docs";
import { expectCoverage } from "../../../support/coverage";

expectCoverage("MISSING_PROVENANCE", "validation");

describe("MISSING_PROVENANCE", () => {
  it("warns for an approved rule without sources or manual authorship, and stays valid", () => {
    const doc = loadFixture();
    doc.businessRules[0]!.manualAuthorship = false;
    const result = validate(doc);
    const issues = result.issues.filter((i) => i.code === "MISSING_PROVENANCE");
    expect(issues).toEqual([expect.objectContaining({ severity: "warning", path: "businessRules[0]" })]);
    expect(result.valid).toBe(true);
  });

  it("does not warn when manual authorship is recorded, a source exists, or the rule is not approved", () => {
    const doc = loadFixture();
    expect(validate(doc).issues.filter((i) => i.code === "MISSING_PROVENANCE")).toEqual([]);
    doc.businessRules[0]!.manualAuthorship = false;
    doc.businessRules[0]!.sourceReferences = [{ documentRevisionId: "rev-1", location: "A1" }];
    expect(validate(doc).issues.filter((i) => i.code === "MISSING_PROVENANCE")).toEqual([]);
    doc.businessRules[0]!.sourceReferences = [];
    doc.businessRules[0]!.status = "candidate";
    expect(validate(doc).issues.filter((i) => i.code === "MISSING_PROVENANCE")).toEqual([]);
  });
});
