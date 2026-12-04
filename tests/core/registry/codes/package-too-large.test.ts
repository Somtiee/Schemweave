import { describe, expect, it } from "vitest";
import { importPackage } from "../../../../src/core/port/import";
import { expectCoverage } from "../../../support/coverage";

expectCoverage("PACKAGE_TOO_LARGE", "package");

describe("PACKAGE_TOO_LARGE", () => {
  it("rejects 50 MiB plus one byte before parsing anything", async () => {
    const bytes = new Uint8Array(50 * 1024 * 1024 + 1);
    const r = await importPackage(bytes);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.issues).toHaveLength(1);
      expect(r.issues[0]).toMatchObject({ code: "PACKAGE_TOO_LARGE", severity: "error" });
    }
  });

  it("does not report the size error for exactly 50 MiB (fails later, as invalid JSON)", async () => {
    const r = await importPackage(new Uint8Array(50 * 1024 * 1024));
    expect(r.ok === false && r.issues[0]!.code).not.toBe("PACKAGE_TOO_LARGE");
  });
});
