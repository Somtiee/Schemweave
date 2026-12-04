import { describe, expect, it } from "vitest";
import { fc } from "../../support/fc-config";
import { FAILING_INPUT_NAME, fakeImporter } from "./fakeImporter";

// Feature: schemweave-platform, Property 22: The WeaveFusion importer contract is deterministic and never throws
describe("Property 22: importer contract", () => {
  it("returns deeply equal results for equal input and never throws", async () => {
    await fc.assert(
      fc.asyncProperty(fc.uint8Array({ maxLength: 200 }), fc.oneof(fc.string({ maxLength: 12 }), fc.constant(FAILING_INPUT_NAME)), async (bytes, name) => {
        const a = await fakeImporter.parse(bytes, name);
        const b = await fakeImporter.parse(new Uint8Array(bytes), name);
        expect(a).toEqual(b);
        if (name === FAILING_INPUT_NAME) expect(a.issues.some((i) => i.severity === "error")).toBe(true);
      }),
    );
  });
});
