import { describe, expect, it } from "vitest";
import { parseWeaveSpec } from "../../../src/core/weavespec/parse";
import { serializeWeaveSpec } from "../../../src/core/weavespec/serialize";
import { fixtureText, loadFixture } from "../../support/docs";

describe("parseWeaveSpec", () => {
  it("parses the valid fixture and preserves warnings", () => {
    const doc = loadFixture();
    doc.businessRules[0]!.manualAuthorship = false;
    const result = parseWeaveSpec(serializeWeaveSpec(doc));
    expect(result.document).not.toBeNull();
    expect(result.issues.map((i) => i.code)).toEqual(["MISSING_PROVENANCE"]);
  });

  it("returns no document and stable issues when the validator reports errors", () => {
    const doc = loadFixture();
    doc.workflows[0]!.states[0]!.isInitial = false;
    doc.entities[0]!.fields[0]!.isPrimaryKey = false;
    const text = serializeWeaveSpec(doc);
    const a = parseWeaveSpec(text);
    const b = parseWeaveSpec(text);
    expect(a.document).toBeNull();
    // Ordered by path: "entities[0]" sorts before "workflows[0]".
    expect(a.issues.map((i) => i.code)).toEqual(["MISSING_PRIMARY_KEY", "INVALID_INITIAL_STATE"]);
    expect(b).toEqual(a);
  });

  it("parses the fixture file as-is", () => {
    expect(parseWeaveSpec(fixtureText()).issues).toEqual([]);
  });
});
