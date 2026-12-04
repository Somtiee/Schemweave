import { describe, expect, it } from "vitest";
import { exportProject } from "../../../src/core/port/export";
import { importPackage } from "../../../src/core/port/import";
import { canonicalJson } from "../../../src/core/weavespec/serialize";
import { serializeWeaveSpec } from "../../../src/core/weavespec/serialize";
import { sha256Hex } from "../../../src/core/weavespec/hash";
import { fixtureText, loadFixture } from "../../support/docs";

const encode = (text: string) => new TextEncoder().encode(text);

describe("WeavePort", () => {
  it("rejects text that is not JSON with issues", async () => {
    const r = await importPackage(encode("this is not json"));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0]).toMatchObject({ code: "INVALID_JSON", severity: "error" });
  });

  it("exports the fixture as a canonical package with the spec version and a SHA-256 hash", async () => {
    const doc = loadFixture();
    const r = await exportProject(doc);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.package.packageFormat).toBe("schemweave-package");
      expect(r.package.packageVersion).toBe("1.0.0");
      expect(r.package.spec).toBe(serializeWeaveSpec(doc));
      expect(r.package.contentHash).toBe(await sha256Hex(r.package.spec));
      expect(r.text).toBe(canonicalJson(r.package));
    }
  });

  it("round-trips export then import to identical serialization", async () => {
    const doc = loadFixture();
    const exported = await exportProject(doc);
    if (!exported.ok) throw new Error("export");
    const imported = await importPackage(encode(exported.text));
    expect(imported.ok).toBe(true);
    if (imported.ok) expect(serializeWeaveSpec(imported.document)).toBe(serializeWeaveSpec(doc));
  });

  it("migrates a package carrying a 0.9.0 spec on import", async () => {
    const spec = fixtureText("weavespec-0.9.0-sample.json");
    const pkg = { packageFormat: "schemweave-package", packageVersion: "0.9.0", contentHash: await sha256Hex(spec), spec };
    const r = await importPackage(encode(JSON.stringify(pkg)));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.document.specVersion).toBe("1.0.0");
      expect(r.document.auditEvents.filter((e) => e.actionCode === "SPEC_MIGRATED")).toHaveLength(1);
    }
  });

  it("rejects a spec with validator errors, returning those issues", async () => {
    const doc = loadFixture();
    doc.entities[0]!.fields.forEach((f) => (f.isPrimaryKey = false));
    const spec = serializeWeaveSpec(doc);
    const pkg = { packageFormat: "schemweave-package", packageVersion: "1.0.0", contentHash: await sha256Hex(spec), spec };
    const r = await importPackage(encode(JSON.stringify(pkg)));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.map((i) => i.code)).toEqual(["MISSING_PRIMARY_KEY"]);
  });

  it("rejects an envelope with the wrong format", async () => {
    const r = await importPackage(encode(JSON.stringify({ packageFormat: "other" })));
    expect(r.ok).toBe(false);
  });

  it("refuses to export a document with validator errors and produces no package", async () => {
    const doc = loadFixture();
    doc.workflows[0]!.states[0]!.isInitial = false;
    const r = await exportProject(doc);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues.some((i) => i.code === "INVALID_INITIAL_STATE")).toBe(true);
    expect("package" in r).toBe(false);
  });

  it("exports a document that has only warnings", async () => {
    const doc = loadFixture();
    doc.businessRules[0]!.manualAuthorship = false;
    expect((await exportProject(doc)).ok).toBe(true);
  });
});
