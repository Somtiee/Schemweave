import { beforeEach, describe, expect, it, vi } from "vitest";
import { openDb } from "../../../src/storage/db";
import { mapDexieError } from "../../../src/storage/errors";
import { loadDraftText, saveDraft } from "../../../src/storage/repositories/drafts";
import { addSimulationRecords, listSimulationRecords } from "../../../src/storage/repositories/simulationRecords";
import { createProject, emptyDocument } from "../../../src/storage/repositories/projects";
import { ensureDefaultWorkspace } from "../../../src/storage/repositories/workspaces";
import { expectCoverage } from "../../support/coverage";
import { resetDb } from "../support/resetDb";

expectCoverage("STORAGE_WRITE_FAILED", "storage");

describe("STORAGE_WRITE_FAILED", () => {
  beforeEach(resetDb);

  it("maps any other abort", () => {
    expect(mapDexieError(new Error("boom")).code).toBe("STORAGE_WRITE_FAILED");
    expect(mapDexieError(new DOMException("aborted", "AbortError")).code).toBe("STORAGE_WRITE_FAILED");
    expect(mapDexieError(undefined).code).toBe("STORAGE_WRITE_FAILED");
  });

  it("is returned when a transaction aborts, leaving the stored draft unchanged", async () => {
    const ws = await ensureDefaultWorkspace();
    if (!ws.ok) throw new Error("workspace");
    const project = await createProject(ws.value.id, "P");
    if (!project.ok) throw new Error("project");
    const before = await loadDraftText(project.value.id);
    const opened = await openDb();
    if (!opened.ok) throw new Error("open");
    const spy = vi.spyOn(opened.value.drafts, "put").mockRejectedValue(new Error("transaction aborted"));
    const result = await saveDraft(project.value.id, emptyDocument("Changed"));
    spy.mockRestore();
    expect(result).toMatchObject({ ok: false, error: { code: "STORAGE_WRITE_FAILED" } });
    expect(await loadDraftText(project.value.id)).toEqual(before);
  });

  it("rolls back a batch when one record is invalid", async () => {
    const row = (id: string) => ({ id, projectId: "p", scenarioId: "s", entityId: "e", fields: {} });
    const result = await addSimulationRecords([row("a"), row("b"), row("a")]);
    expect(result).toMatchObject({ ok: false, error: { code: "STORAGE_WRITE_FAILED" } });
    expect(await listSimulationRecords("p")).toEqual({ ok: true, value: [] });
  });
});
