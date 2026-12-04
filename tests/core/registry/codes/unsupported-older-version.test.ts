import { describe, expect, it } from "vitest";
import { parseWeaveSpec } from "../../../../src/core/weavespec/parse";
import { expectCoverage } from "../../../support/coverage";
import { loadFixture } from "../../../support/docs";

expectCoverage("UNSUPPORTED_OLDER_VERSION", "validation");

describe("UNSUPPORTED_OLDER_VERSION", () => {
  it.each(["0.8.9", "0.0.1", "0.1.0"])("rejects %s", (v) => {
    const r = parseWeaveSpec(JSON.stringify({ ...loadFixture(), specVersion: v }));
    expect(r.document).toBeNull();
    expect(r.issues).toEqual([expect.objectContaining({ code: "UNSUPPORTED_OLDER_VERSION", severity: "error" })]);
  });
});
