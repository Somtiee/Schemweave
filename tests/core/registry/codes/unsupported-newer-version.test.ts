import { describe, expect, it } from "vitest";
import { parseWeaveSpec } from "../../../../src/core/weavespec/parse";
import { expectCoverage } from "../../../support/coverage";
import { loadFixture } from "../../../support/docs";

expectCoverage("UNSUPPORTED_NEWER_VERSION", "validation");

describe("UNSUPPORTED_NEWER_VERSION", () => {
  it.each(["1.0.1", "1.1.0", "2.0.0", "10.0.0"])("rejects %s without migrating", (v) => {
    const input = { ...loadFixture(), specVersion: v };
    const before = JSON.stringify(input);
    const r = parseWeaveSpec(before);
    expect(r.document).toBeNull();
    expect(r.issues).toEqual([expect.objectContaining({ code: "UNSUPPORTED_NEWER_VERSION", severity: "error" })]);
    expect(JSON.stringify(input)).toBe(before);
  });
});
