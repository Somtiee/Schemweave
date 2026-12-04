import { describe, expect, it } from "vitest";
import { importPackage } from "../../../../src/core/port/import";
import { expectCoverage } from "../../../support/coverage";

expectCoverage("PACKAGE_RESOURCE_LIMIT_EXCEEDED", "package");

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

/** Nests `levels` arrays below the root object, so the total JSON depth is levels + 1. */
function nested(levels: number): unknown {
  let inner: unknown = [];
  for (let i = 1; i < levels; i++) inner = [inner];
  return { packageFormat: "schemweave-package", payload: inner };
}

describe("PACKAGE_RESOURCE_LIMIT_EXCEEDED", () => {
  it("rejects nesting depth 65 and names the depth limit; depth 64 passes this check", async () => {
    const over = await importPackage(encode(nested(64))); // root (1) + 64 arrays = 65
    expect(over.ok).toBe(false);
    if (!over.ok) {
      expect(over.issues).toHaveLength(1);
      expect(over.issues[0]).toMatchObject({ code: "PACKAGE_RESOURCE_LIMIT_EXCEEDED", severity: "error" });
      expect(over.issues[0]!.message).toMatch(/depth/);
    }
    const atLimit = await importPackage(encode(nested(63))); // depth 64
    expect(atLimit.ok === false && atLimit.issues[0]!.code).not.toBe("PACKAGE_RESOURCE_LIMIT_EXCEEDED");
  });

  it("rejects 100,001 elements and names the element limit; 100,000 passes this check", async () => {
    const over = await importPackage(encode({ packageFormat: "schemweave-package", items: new Array(100001).fill(0) }));
    expect(over.ok).toBe(false);
    if (!over.ok) {
      expect(over.issues[0]).toMatchObject({ code: "PACKAGE_RESOURCE_LIMIT_EXCEEDED" });
      expect(over.issues[0]!.message).toMatch(/element/);
    }
    const atLimit = await importPackage(encode({ packageFormat: "schemweave-package", items: new Array(100000).fill(0) }));
    expect(atLimit.ok === false && atLimit.issues[0]!.code).not.toBe("PACKAGE_RESOURCE_LIMIT_EXCEEDED");
  });
});
