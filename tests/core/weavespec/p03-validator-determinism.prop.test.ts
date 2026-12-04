import { describe, expect, it } from "vitest";
import { fc } from "../../support/fc-config";
import { arbitraryAnyDocument, arbitraryValidDocument } from "../../support/arbitraries/weaveSpec";
import { validate } from "../../../src/core/weavespec/validate";

// Feature: schemweave-platform, Property 3: Validator determinism and stable ordering
describe("Property 3: validator determinism and stable ordering", () => {
  it("returns equal, sorted issue lists on repeated calls", () => {
    fc.assert(
      fc.property(arbitraryAnyDocument(), (doc) => {
        const a = validate(doc);
        const b = validate(structuredClone(doc));
        expect(a).toEqual(b);
        for (let i = 1; i < a.issues.length; i++) {
          const p = a.issues[i - 1]!;
          const q = a.issues[i]!;
          const order = p.path < q.path ? -1 : p.path > q.path ? 1 : p.code < q.code ? -1 : p.code > q.code ? 1 : p.message <= q.message ? -1 : 1;
          expect(order).toBeLessThanOrEqual(0);
        }
        expect(a.valid).toBe(!a.issues.some((x) => x.severity === "error"));
      }),
    );
  });

  it("produces zero error issues for documents valid by construction", () => {
    fc.assert(
      fc.property(arbitraryValidDocument(), (doc) => {
        expect(validate(doc).issues.filter((i) => i.severity === "error")).toEqual([]);
      }),
    );
  });
});
