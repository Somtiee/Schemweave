import Dexie from "dexie";
import { beforeEach, describe, expect, it } from "vitest";
import { DB_NAME, TABLE_NAMES, openDb, resetDbForTests } from "../../src/storage/db";
import { countWorkspaceRecords, deleteWorkspace, exportAll } from "../../src/storage/dataManagement";
import { loadDraft, loadDraftText, saveDraft } from "../../src/storage/repositories/drafts";
import { createFromImport, createProject, emptyDocument, listProjects } from "../../src/storage/repositories/projects";
import { createPublishedVersion, listPublishedVersions } from "../../src/storage/repositories/publishedVersions";
import { addOperationalRecords, listOperationalRecords } from "../../src/storage/repositories/operationalRecords";
import { addSimulationRecords } from "../../src/storage/repositories/simulationRecords";
import { appendAuditEvent } from "../../src/storage/repositories/auditEvents";
import { addImportedDocument } from "../../src/storage/repositories/importedDocuments";
import { addDocumentRevision } from "../../src/storage/repositories/documentRevisions";
import { getSetting, setSetting } from "../../src/storage/repositories/settings";
import { createWorkspace, ensureDefaultWorkspace, listWorkspaces } from "../../src/storage/repositories/workspaces";
import { serializeWeaveSpec } from "../../src/core/weavespec/serialize";
import { loadFixture } from "../support/docs";
import { resetDb } from "./support/resetDb";

const SHA = "a".repeat(64);

async function seedWorkspace(name = "Acme") {
  const ws = await createWorkspace(name);
  if (!ws.ok) throw new Error("workspace");
  const p = await createProject(ws.value.id, "Project A");
  if (!p.ok) throw new Error("project");
  const projectId = p.value.id;
  await addImportedDocument({ id: `doc-${projectId}`, projectId, fileName: "a.csv", fileType: "csv", byteSize: 3, contentHash: SHA });
  await addDocumentRevision({ id: `rev-${projectId}`, projectId, importedDocumentId: `doc-${projectId}`, contentHash: SHA, importedAt: "2026-01-01T00:00:00.000Z" });
  await addSimulationRecords([{ id: `sim-${projectId}`, projectId, scenarioId: "s", entityId: "e", fields: { n: 1 } }]);
  await addOperationalRecords([{ id: `op-${projectId}`, projectId, entityId: "e", fields: { n: 1 }, createdAt: "2026-01-01T00:00:00.000Z" }]);
  await createPublishedVersion(projectId, loadFixture(), "first");
  await appendAuditEvent({ id: `au-${projectId}`, projectId, timestamp: "2026-01-01T00:00:00.000Z", actor: "tester", actionCode: "X", subjectId: projectId });
  await setSetting(`workspace:${ws.value.id}:note`, "hello");
  const opened = await openDb();
  if (!opened.ok) throw new Error("open");
  await opened.value.documentBlobs.put({ id: `rev-${projectId}`, projectId, bytes: new Uint8Array([1, 2, 3]), byteSize: 3 });
  await opened.value.workflowInstances.put({ id: `wi-${projectId}`, projectId, workflowId: "wf", versionId: "v", status: "active", instance: {} as never, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" });
  await opened.value.workflowEvents.put({ id: `wi-${projectId}:e1`, instanceId: `wi-${projectId}`, projectId, eventId: "e1", processedAt: "2026-01-01T00:00:00.000Z", accepted: true, code: null, message: null });
  return { workspaceId: ws.value.id, projectId };
}

describe("Local_Store", () => {
  beforeEach(resetDb);

  it("round-trips a record in all fourteen tables", async () => {
    const { workspaceId, projectId } = await seedWorkspace();
    const opened = await openDb();
    if (!opened.ok) throw new Error("open");
    const db = opened.value;
    expect(TABLE_NAMES).toHaveLength(14);
    for (const table of TABLE_NAMES) {
      const count = await db.table(table).count();
      expect(count, table).toBeGreaterThan(0);
    }
    expect((await db.workspaces.get(workspaceId))?.name).toBe("Acme");
    expect((await db.drafts.get(projectId))?.projectId).toBe(projectId);
  });

  it("stores exactly one draft per project", async () => {
    const { projectId } = await seedWorkspace();
    await saveDraft(projectId, emptyDocument("one"));
    await saveDraft(projectId, emptyDocument("two"));
    const opened = await openDb();
    if (!opened.ok) throw new Error("open");
    expect(await opened.value.drafts.where("projectId").equals(projectId).count()).toBe(1);
  });

  it("upgrades a version-0 style database in ascending order and preserves records", async () => {
    await resetDb();
    const old = new Dexie(DB_NAME);
    old.version(0.5).stores({ workspaces: "id, name", projects: "id, workspaceId" });
    await old.open();
    await old.table("workspaces").put({ id: "w-old", name: "Legacy", createdAt: "2020-01-01T00:00:00.000Z" });
    await old.table("projects").put({ id: "p-old", workspaceId: "w-old", name: "Old", createdAt: "2020-01-01T00:00:00.000Z" });
    old.close();
    await resetDbForTests();
    const opened = await openDb();
    expect(opened.ok).toBe(true);
    const workspaces = await listWorkspaces();
    expect(workspaces).toMatchObject({ ok: true, value: [{ id: "w-old", name: "Legacy" }] });
    expect(await listProjects("w-old")).toMatchObject({ ok: true, value: [{ id: "p-old" }] });
    expect(await getSetting("schemaVersion")).toEqual({ ok: true, value: "4" });
    if (opened.ok) expect(opened.value.tables.map((t) => t.name).sort()).toEqual([...TABLE_NAMES].sort());
  });

  it("rejects a draft with an error issue and keeps the prior draft", async () => {
    const { projectId } = await seedWorkspace();
    const good = loadFixture();
    expect(await saveDraft(projectId, good)).toEqual({ ok: true });
    const before = await loadDraftText(projectId);
    const bad = loadFixture();
    bad.workflows[0]!.states[0]!.isInitial = false;
    const result = await saveDraft(projectId, bad);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues?.map((i) => i.code)).toEqual(["INVALID_INITIAL_STATE"]);
    expect(await loadDraftText(projectId)).toEqual(before);
  });

  it("accepts a draft whose result has only warnings", async () => {
    const { projectId } = await seedWorkspace();
    const doc = loadFixture();
    doc.businessRules[0]!.manualAuthorship = false;
    expect(await saveDraft(projectId, doc)).toEqual({ ok: true });
    const loaded = await loadDraft(projectId);
    expect(loaded.ok && loaded.value?.issues.map((i) => i.code)).toEqual(["MISSING_PROVENANCE"]);
    expect(loaded.ok && loaded.value?.document).not.toBeNull();
  });

  it("writes canonical text and creates published versions with a SHA-256 hash and numbers 1, 2", async () => {
    const { projectId } = await seedWorkspace();
    const doc = loadFixture();
    expect(await saveDraft(projectId, doc)).toEqual({ ok: true });
    expect(await loadDraftText(projectId)).toEqual({ ok: true, value: serializeWeaveSpec(doc) });
    const listed = await listPublishedVersions(projectId);
    expect(listed.ok && listed.value.map((v) => v.versionNumber)).toEqual([1]);
    const second = await createPublishedVersion(projectId, doc, "second");
    expect(second.ok && second.version.versionNumber).toBe(2);
    expect(second.ok && second.version.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(second.ok && second.version.specText).toBe(serializeWeaveSpec(doc));
  });

  it("refuses a published version for an invalid document and persists nothing", async () => {
    const { projectId } = await seedWorkspace();
    const bad = loadFixture();
    bad.entities[0]!.fields.forEach((f) => (f.isPrimaryKey = false));
    const result = await createPublishedVersion(projectId, bad, "x");
    expect(result.ok).toBe(false);
    const listed = await listPublishedVersions(projectId);
    expect(listed.ok && listed.value).toHaveLength(1);
  });

  it("createFromImport adds a new project with a new id and leaves existing projects unchanged", async () => {
    const { workspaceId, projectId } = await seedWorkspace();
    const before = await listProjects(workspaceId);
    const created = await createFromImport(loadFixture(), workspaceId);
    expect(created.ok).toBe(true);
    const after = await listProjects(workspaceId);
    if (!before.ok || !after.ok || !created.ok) throw new Error("lists");
    expect(after.value).toHaveLength(before.value.length + 1);
    expect(created.project.id).not.toBe(projectId);
    for (const p of before.value) expect(after.value).toContainEqual(p);
  });

  it("creates the default workspace once", async () => {
    const a = await ensureDefaultWorkspace();
    const b = await ensureDefaultWorkspace();
    expect(a.ok && b.ok && a.value.id === b.value.id).toBe(true);
  });
});

describe("data management", () => {
  beforeEach(resetDb);

  it("exports only the selected optional categories (none by default)", async () => {
    await seedWorkspace();
    const plain = await exportAll();
    if (!plain.ok) throw new Error("export");
    expect(plain.value.workspaces).toHaveLength(1);
    expect(plain.value.projects).toHaveLength(1);
    expect(plain.value.publishedVersions).toHaveLength(1);
    expect("operationalRecords" in plain.value).toBe(false);
    expect("auditEvents" in plain.value).toBe(false);
    const ops = await exportAll({ includeOperationalRecords: true });
    expect(ops.ok && ops.value.operationalRecords).toHaveLength(1);
    expect(ops.ok && "auditEvents" in ops.value).toBe(false);
    const audit = await exportAll({ includeAuditEvents: true });
    expect(audit.ok && audit.value.auditEvents).toHaveLength(1);
    expect(audit.ok && "operationalRecords" in audit.value).toBe(false);
    expect(() => JSON.stringify(plain.value)).not.toThrow();
  });

  it("counts, then deletes only after the typed name matches, returning the integer count", async () => {
    const { workspaceId } = await seedWorkspace("Acme");
    const other = await seedWorkspace("Other");
    const count = await countWorkspaceRecords(workspaceId);
    // workspace 1 + project 1 + draft 1 + imported 1 + revision 1 + blob 1 + sim 1 + op 1 + published 1 + audit 1 + setting 1
    // + workflow instance 1 + processed workflow event 1 + the operational record's history entry 1 (Phase 08A)
    expect(count).toEqual({ ok: true, value: 14 });

    const wrong = await deleteWorkspace(workspaceId, "wrong");
    expect(wrong).toMatchObject({ ok: false, reason: "CONFIRMATION_MISMATCH" });
    expect(await countWorkspaceRecords(workspaceId)).toEqual({ ok: true, value: 14 });

    const done = await deleteWorkspace(workspaceId, "Acme");
    expect(done).toEqual({ ok: true, removed: 14 });
    expect(await countWorkspaceRecords(workspaceId)).toEqual({ ok: true, value: 0 });
    expect(await countWorkspaceRecords(other.workspaceId)).toEqual({ ok: true, value: 14 });
    expect(await listPublishedVersions(other.projectId).then((r) => r.ok && r.value.length)).toBe(1);
    expect(await listOperationalRecords(other.projectId).then((r) => r.ok && r.value.length)).toBe(1);
  });

  it("restores everything and says no data was deleted when the deletion fails", async () => {
    const { workspaceId } = await seedWorkspace("Acme");
    const before = await exportAll({ includeAuditEvents: true, includeOperationalRecords: true });
    const result = await deleteWorkspace(workspaceId, "Acme", {
      afterTableDeleted: (table) => {
        if (table === "drafts") throw new Error("injected failure");
      },
    });
    expect(result).toMatchObject({ ok: false });
    expect(result.ok === false && result.message).toMatch(/No data was deleted/);
    expect(await countWorkspaceRecords(workspaceId)).toEqual({ ok: true, value: 14 });
    const after = await exportAll({ includeAuditEvents: true, includeOperationalRecords: true });
    expect(after).toEqual(before);
  });
});
