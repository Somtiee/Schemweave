import { beforeEach, describe, expect, it } from "vitest";
import { openDb } from "../../../src/storage/db";
import { mapDexieError } from "../../../src/storage/errors";
import { createPublishedVersion, listPublishedVersions } from "../../../src/storage/repositories/publishedVersions";
import * as publishedVersionsModule from "../../../src/storage/repositories/publishedVersions";
import { expectCoverage } from "../../support/coverage";
import { loadFixture } from "../../support/docs";
import { resetDb } from "../support/resetDb";

expectCoverage("PUBLISHED_VERSION_IMMUTABLE", "storage");

describe("PUBLISHED_VERSION_IMMUTABLE", () => {
  beforeEach(resetDb);

  it("exports no update or delete function from the repository", () => {
    const names = Object.keys(publishedVersionsModule);
    expect(names.filter((n) => /update|delete|remove|overwrite/i.test(n))).toEqual([]);
  });

  it("rejects a direct update, overwrite and delete and leaves the row unchanged", async () => {
    const created = await createPublishedVersion("proj-1", loadFixture(), "first");
    if (!created.ok) throw new Error("create");
    const original = structuredClone(created.version);
    const opened = await openDb();
    if (!opened.ok) throw new Error("open");
    const db = opened.value;

    const updateError = await db.publishedVersions.update(original.id, { changeSummary: "changed" }).then(() => null, (e: unknown) => e);
    const putError = await db.publishedVersions.put({ ...original, specText: "tampered" }).then(() => null, (e: unknown) => e);
    const deleteError = await db.publishedVersions.delete(original.id).then(() => null, (e: unknown) => e);
    for (const e of [updateError, putError, deleteError]) {
      expect(e).not.toBeNull();
      expect(mapDexieError(e).code).toBe("PUBLISHED_VERSION_IMMUTABLE");
    }
    expect(await db.publishedVersions.get(original.id)).toEqual(original);
    const listed = await listPublishedVersions("proj-1");
    expect(listed).toEqual({ ok: true, value: [original] });
  });
});
