import { describe, expect, it } from "vitest";
import { exportProject } from "../../../../src/core/port/export";
import { importPackage } from "../../../../src/core/port/import";
import { expectCoverage } from "../../../support/coverage";
import { loadFixture } from "../../../support/docs";

expectCoverage("PACKAGE_HASH_MISMATCH", "package");

describe("PACKAGE_HASH_MISMATCH", () => {
  it("rejects a package whose spec text no longer matches its hash", async () => {
    const exported = await exportProject(loadFixture());
    if (!exported.ok) throw new Error("export");
    const tampered = { ...exported.package, spec: exported.package.spec.replace("Inventory Sample", "Tampered Sample") };
    const r = await importPackage(new TextEncoder().encode(JSON.stringify(tampered)));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues).toEqual([expect.objectContaining({ code: "PACKAGE_HASH_MISMATCH", severity: "error" })]);
  });

  it("rejects a package whose hash was altered", async () => {
    const exported = await exportProject(loadFixture());
    if (!exported.ok) throw new Error("export");
    const tampered = { ...exported.package, contentHash: "0".repeat(64) };
    const r = await importPackage(new TextEncoder().encode(JSON.stringify(tampered)));
    expect(r.ok === false && r.issues[0]!.code).toBe("PACKAGE_HASH_MISMATCH");
  });
});
