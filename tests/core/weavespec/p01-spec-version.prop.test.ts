import { describe, expect, it } from "vitest";
import { fc } from "../../support/fc-config";
import { parseSemver } from "../../../src/core/weavespec/semver";
import { parseWeaveSpec } from "../../../src/core/weavespec/parse";

const STRICT = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;

const versionLike = fc.oneof(
  fc.string({ maxLength: 12 }),
  fc.tuple(fc.nat(30), fc.nat(30), fc.nat(30)).map((p) => p.join(".")),
  fc.tuple(fc.nat(30), fc.nat(30), fc.nat(30)).map((p) => p.map((n) => `0${n}`).join(".")),
  fc.tuple(fc.nat(9), fc.nat(9)).map((p) => p.join(".")),
  fc.tuple(fc.nat(9), fc.nat(9), fc.nat(9)).map((p) => `${p.join(".")}-beta`),
);

// Feature: schemweave-platform, Property 1: specVersion format is preserved and checked, never invented
describe("Property 1: specVersion format is checked, never invented", () => {
  it("accepts exactly MAJOR.MINOR.PATCH without leading zeros", () => {
    fc.assert(
      fc.property(versionLike, (v) => {
        expect(parseSemver(v) !== null).toBe(STRICT.test(v));
      }),
    );
  });

  it("rejects malformed values with INVALID_SPEC_VERSION and never defaults them", () => {
    fc.assert(
      fc.property(versionLike, (v) => {
        const r = parseWeaveSpec(JSON.stringify({ specVersion: v }));
        if (STRICT.test(v)) {
          expect(r.issues.some((i) => i.code === "INVALID_SPEC_VERSION")).toBe(false);
        } else {
          expect(r.document).toBeNull();
          expect(r.issues).toEqual([expect.objectContaining({ code: "INVALID_SPEC_VERSION", path: "specVersion" })]);
        }
      }),
    );
  });
});
