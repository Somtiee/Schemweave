import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDb } from "../../../src/storage/db";
import { mapDexieError } from "../../../src/storage/errors";
import { listWorkspaces } from "../../../src/storage/repositories/workspaces";
import { expectCoverage } from "../../support/coverage";
import { resetDb } from "../support/resetDb";

expectCoverage("STORAGE_ACCESS_DENIED", "storage");

describe("STORAGE_ACCESS_DENIED", () => {
  beforeEach(resetDb);
  afterEach(() => vi.unstubAllGlobals());

  it("maps a SecurityError DOMException", () => {
    expect(mapDexieError(new DOMException("denied", "SecurityError")).code).toBe("STORAGE_ACCESS_DENIED");
  });

  it("is returned, with no data persisted, when IndexedDB is unavailable", async () => {
    await resetDb();
    vi.stubGlobal("indexedDB", undefined);
    const opened = await openDb();
    expect(opened).toMatchObject({ ok: false, error: { code: "STORAGE_ACCESS_DENIED" } });
    const listed = await listWorkspaces();
    expect(listed).toMatchObject({ ok: false, error: { code: "STORAGE_ACCESS_DENIED" } });
    vi.unstubAllGlobals();
    await resetDb();
    const after = await listWorkspaces();
    expect(after).toEqual({ ok: true, value: [] });
  });
});
