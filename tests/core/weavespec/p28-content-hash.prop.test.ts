import { describe, it, expect } from "vitest";
import { fc } from "../../support/fc-config";
import { sha256Hex } from "../../../src/core/weavespec/hash";

// Feature: schemweave-platform, Property 28: Content hashing is deterministic
describe("Property 28: content hashing is deterministic", () => {
  it("hashes any byte array to the same 64 lowercase hex characters every time", async () => {
    await fc.assert(
      fc.asyncProperty(fc.uint8Array({ maxLength: 512 }), async (bytes) => {
        const a = await sha256Hex(bytes);
        const b = await sha256Hex(new Uint8Array(bytes));
        expect(a).toMatch(/^[0-9a-f]{64}$/);
        expect(a).toBe(b);
      }),
    );
  });
});
