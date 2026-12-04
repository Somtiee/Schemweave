import { describe, expect, it } from "vitest";
import { parseWeaveSpec } from "../../../../src/core/weavespec/parse";
import { expectCoverage } from "../../../support/coverage";
import { loadFixture } from "../../../support/docs";

expectCoverage("SCHEMA_VIOLATION", "validation");

describe("SCHEMA_VIOLATION", () => {
  it.each([["[]"], ['"text"'], ["42"], ["null"]])("rejects a non-object value %s", (text) => {
    const r = parseWeaveSpec(text);
    expect(r.document).toBeNull();
    expect(r.issues).toEqual([expect.objectContaining({ code: "SCHEMA_VIOLATION", severity: "error", path: "$" })]);
  });

  it("rejects a document without specVersion", () => {
    const r = parseWeaveSpec("{}");
    expect(r.issues).toEqual([expect.objectContaining({ code: "SCHEMA_VIOLATION", path: "specVersion" })]);
  });

  it("returns one issue per schema failure and skips referential checks", () => {
    const doc = JSON.parse(JSON.stringify(loadFixture()));
    doc.entities[0].name = 42;
    doc.entities[1].fields[0].fieldType = "blob";
    doc.entities[0].fields[1].id = ""; // also a referential problem that must not be reported
    doc.workflows[0].states[0].isInitial = false; // would be INVALID_INITIAL_STATE
    const r = parseWeaveSpec(JSON.stringify(doc));
    expect(r.document).toBeNull();
    expect(r.issues.every((i) => i.code === "SCHEMA_VIOLATION")).toBe(true);
    expect(r.issues.map((i) => i.path).sort()).toEqual(
      ["entities[0].fields[1].id", "entities[0].name", "entities[1].fields[0].fieldType"].sort(),
    );
  });
});
