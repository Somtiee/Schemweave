import { describe, expect, it } from "vitest";
import { fc } from "../support/fc-config";
import { loadFixture } from "../support/docs";
import { createPublishedVersion, listPublishedVersions } from "../../src/storage/repositories/publishedVersions";
import { resetDb } from "./support/resetDb";

// Feature: schemweave-platform, Property 18: Published_Version numbering has no gaps or repeats
describe("Property 18: Published_Version numbering has no gaps or repeats", () => {
  it("numbers N creations exactly 1..N, per project, even when started concurrently", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 6 }), fc.boolean(), fc.string({ minLength: 1, maxLength: 20 }), async (n, concurrent, summary) => {
        await resetDb();
        const doc = loadFixture();
        const make = (project: string) => createPublishedVersion(project, doc, summary);
        if (concurrent) await Promise.all(Array.from({ length: n }, () => make("p1")));
        else for (let i = 0; i < n; i++) await make("p1");
        await make("p2");
        const p1 = await listPublishedVersions("p1");
        const p2 = await listPublishedVersions("p2");
        expect(p1.ok && p1.value.map((v) => v.versionNumber)).toEqual(Array.from({ length: n }, (_, i) => i + 1));
        expect(p2.ok && p2.value.map((v) => v.versionNumber)).toEqual([1]);
      }),
    );
  });
});
