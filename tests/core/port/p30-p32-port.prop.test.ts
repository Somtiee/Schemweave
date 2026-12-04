import { describe, expect, it } from "vitest";
import { fc } from "../../support/fc-config";
import { arbitraryAnyDocument, arbitraryValidDocument } from "../../support/arbitraries/weaveSpec";
import { exportProject } from "../../../src/core/port/export";
import { importPackage } from "../../../src/core/port/import";
import { sha256Hex } from "../../../src/core/weavespec/hash";
import { serializeWeaveSpec } from "../../../src/core/weavespec/serialize";
import { validate } from "../../../src/core/weavespec/validate";

const encode = (value: unknown) => new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value));

// Feature: schemweave-platform, Property 30: WeavePort export/import round-trip
describe("Property 30: export/import round-trip", () => {
  it("imports an exported project to a text-identical document", async () => {
    await fc.assert(
      fc.asyncProperty(arbitraryValidDocument(), async (doc) => {
        const exported = await exportProject(doc);
        expect(exported.ok).toBe(true);
        if (!exported.ok) return;
        const imported = await importPackage(encode(exported.text));
        expect(imported.ok).toBe(true);
        if (imported.ok) expect(serializeWeaveSpec(imported.document)).toBe(serializeWeaveSpec(doc));
      }),
    );
  });
});

// Feature: schemweave-platform, Property 31: A content-hash mismatch always and only fails import with PACKAGE_HASH_MISMATCH
describe("Property 31: hash mismatch always and only fails import with PACKAGE_HASH_MISMATCH", () => {
  it("fails with the hash code exactly when the recomputed hash differs", async () => {
    await fc.assert(
      fc.asyncProperty(arbitraryValidDocument(), fc.boolean(), fc.nat(63), async (doc, tamper, position) => {
        const exported = await exportProject(doc);
        if (!exported.ok) throw new Error("export");
        const hash = exported.package.contentHash;
        const wrong = hash.slice(0, position) + (hash[position] === "0" ? "1" : "0") + hash.slice(position + 1);
        const pkg = { ...exported.package, contentHash: tamper ? wrong : hash };
        expect(pkg.contentHash === (await sha256Hex(pkg.spec))).toBe(!tamper);
        const r = await importPackage(encode(pkg));
        if (tamper) expect(r.ok === false && r.issues.map((i) => i.code)).toEqual(["PACKAGE_HASH_MISMATCH"]);
        else expect(r.ok).toBe(true);
      }),
    );
  });
});

// Feature: schemweave-platform, Property 32: Export is gated exactly by validator errors
describe("Property 32: export is gated exactly by validator errors", () => {
  it("produces a package iff the validator reports no error", async () => {
    await fc.assert(
      fc.asyncProperty(arbitraryAnyDocument(), async (doc) => {
        const validity = validate(doc);
        const r = await exportProject(doc);
        expect(r.ok).toBe(validity.valid);
        if (!r.ok) expect(r.issues).toEqual(validity.issues);
      }),
    );
  });
});
