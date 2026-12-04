import { describe, expect, it } from "vitest";
import { validate } from "../../../../src/core/weavespec/validate";
import { loadFixture } from "../../../support/docs";
import { expectCoverage } from "../../../support/coverage";

expectCoverage("DUPLICATE_ID", "validation");

describe("DUPLICATE_ID", () => {
  it("reports one issue per occurrence after the first, across element types", () => {
    const doc = loadFixture();
    (doc.entities[1] as { id: string }).id = "ent-item";
    (doc.workflows[0] as { id: string }).id = "ent-item";
    const issues = validate(doc).issues.filter((i) => i.code === "DUPLICATE_ID");
    expect(issues.map((i) => i.path)).toEqual(["entities[1].id", "workflows[0].id"]);
    expect(issues.every((i) => i.severity === "error")).toBe(true);
    expect(validate(doc).valid).toBe(false);
  });

  it("detects a field id that collides with an entity id", () => {
    const doc = loadFixture();
    (doc.entities[0] as { fields: { id: string }[] }).fields[1]!.id = "ent-item";
    const issues = validate(doc).issues.filter((i) => i.code === "DUPLICATE_ID");
    expect(issues).toHaveLength(1);
    expect(issues[0]!.path).toBe("entities[0].fields[1].id");
  });

  it("reports nothing for the valid fixture", () => {
    expect(validate(loadFixture()).issues.filter((i) => i.code === "DUPLICATE_ID")).toEqual([]);
  });
});
