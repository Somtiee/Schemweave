import Dexie from "dexie";
import { beforeEach, describe, expect, it } from "vitest";
import { DB_NAME, openDb, resetDbForTests } from "../../../src/storage/db";
import { mapDexieError } from "../../../src/storage/errors";
import { expectCoverage } from "../../support/coverage";
import { resetDb } from "../support/resetDb";

expectCoverage("STORAGE_SCHEMA_NEWER", "storage");

const STORES = {
  workspaces: "id, name",
  projects: "id, workspaceId, [workspaceId+name]",
  drafts: "projectId",
  importedDocuments: "id, projectId, contentHash",
  documentRevisions: "id, importedDocumentId, contentHash, projectId",
  simulationRecords: "id, projectId, scenarioId",
  operationalRecords: "id, projectId, entityId",
  publishedVersions: "id, projectId, &[projectId+versionNumber]",
  auditEvents: "id, projectId, timestamp",
  settings: "key",
  documentBlobs: "id, projectId",
  workflowInstances: "id, projectId, workflowId, status",
  workflowEvents: "id, instanceId, projectId",
  recordRevisions: "id, projectId, recordId, [projectId+recordId]",
};

describe("STORAGE_SCHEMA_NEWER", () => {
  beforeEach(resetDb);

  it("maps a VersionError", () => {
    expect(mapDexieError(new DOMException("older", "VersionError")).code).toBe("STORAGE_SCHEMA_NEWER");
  });

  it("is returned when the stored data was written by a newer application, and the data is untouched", async () => {
    const future = new Dexie(DB_NAME);
    future.version(4).stores(STORES);
    await future.open();
    await future.table("settings").put({ key: "schemaVersion", value: "5" });
    await future.table("workspaces").put({ id: "w-future", name: "From the future", createdAt: "2030-01-01T00:00:00.000Z" });
    future.close();

    await resetDbForTests();
    const opened = await openDb();
    expect(opened).toMatchObject({ ok: false, error: { code: "STORAGE_SCHEMA_NEWER" } });

    const check = new Dexie(DB_NAME);
    await check.open();
    expect(await check.table("settings").get("schemaVersion")).toEqual({ key: "schemaVersion", value: "5" });
    expect(await check.table("workspaces").toArray()).toEqual([{ id: "w-future", name: "From the future", createdAt: "2030-01-01T00:00:00.000Z" }]);
    check.close();
  });
});
