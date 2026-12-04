import { describe, expect, it } from "vitest";
import { validate } from "../../../../src/core/weavespec/validate";
import { loadFixture } from "../../../support/docs";
import { expectCoverage } from "../../../support/coverage";

expectCoverage("MISSING_PRIMARY_KEY", "validation");

describe("MISSING_PRIMARY_KEY", () => {
  it("flags an entity with zero primary key fields at the entity path", () => {
    const doc = loadFixture();
    doc.entities[1]!.fields.forEach((f) => (f.isPrimaryKey = false));
    const issues = validate(doc).issues.filter((i) => i.code === "MISSING_PRIMARY_KEY");
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ severity: "error", path: "entities[1]" });
  });

  it("accepts the valid fixture", () => {
    expect(validate(loadFixture()).issues.filter((i) => i.code === "MISSING_PRIMARY_KEY")).toEqual([]);
  });
});
