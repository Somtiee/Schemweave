import { beforeEach, describe, expect, it, vi } from "vitest";
import { openDb } from "../../../src/storage/db";
import { mapDexieError } from "../../../src/storage/errors";
import { loadDraftText, saveDraft } from "../../../src/storage/repositories/drafts";
import { createProject, emptyDocument } from "../../../src/storage/repositories/projects";
import { ensureDefaultWorkspace } from "../../../src/storage/repositories/workspaces";
import { expectCoverage } from "../../support/coverage";
import { resetDb } from "../support/resetDb";

expectCoverage("STORAGE_QUOTA_EXCEEDED", "storage");

describe("STORAGE_QUOTA_EXCEEDED", () => {
  beforeEach(resetDb);

  it("maps a QuotaExceededError DOMException", () => {
    expect(mapDexieError(new DOMException("full", "QuotaExceededError")).code).toBe("STORAGE_QUOTA_EXCEEDED");
  });

  it("is returned from a failing write and leaves stored data unchanged", async () => {
    const ws = await ensureDefaultWorkspace();
    if (!ws.ok) throw new Error("workspace");
    const project = await createProject(ws.value.id, "P");
    if (!project.ok) throw new Error("project");
    const before = await loadDraftText(project.value.id);
    const opened = await openDb();
    if (!opened.ok) throw new Error("open");
    const spy = vi.spyOn(opened.value.drafts, "put").mockRejectedValue(new DOMException("full", "QuotaExceededError"));
    const doc = emptyDocument("Changed");
    const result = await saveDraft(project.value.id, doc);
    spy.mockRestore();
    expect(result).toMatchObject({ ok: false, error: { code: "STORAGE_QUOTA_EXCEEDED" } });
    expect(await loadDraftText(project.value.id)).toEqual(before);
  });
});
