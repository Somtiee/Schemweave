import { beforeEach, describe, expect, it } from "vitest";
import { expectCoverage } from "../support/coverage";
import { resetDb } from "./support/resetDb";
import { openDb } from "../../src/storage/db";
import { createWorkspace } from "../../src/storage/repositories/workspaces";
import { createProject } from "../../src/storage/repositories/projects";
import { saveDraft } from "../../src/storage/repositories/drafts";
import { listAuditEvents } from "../../src/storage/repositories/auditEvents";
import { createRecord, deleteRecord, loadRuntimeData, updateRecord, versionOf, type AppContext, type AppResult } from "../../src/storage/repositories/app";
import { listRecordHistory, previewRestore, restoreRecord } from "../../src/storage/repositories/recordHistory";
import { deleteProject } from "../../src/storage/dataManagement";
import type { WeaveSpecDocument } from "../../src/core/weavespec/schema";

expectCoverage("RECORD_RESTORED", "audit");

/** Two entities with a reference, no workflow, so records are edited directly. Generic names, no business domain. */
function model(): WeaveSpecDocument {
  return {
    specVersion: "1.0.0",
    workspaceMeta: { id: "w", name: "History" },
    importedDocuments: [],
    documentRevisions: [],
    entities: [
      { id: "parent", name: "Parent", sourceReferences: [], fields: [{ id: "pk", name: "Code", fieldType: "string", isPrimaryKey: true, required: true, unique: true, sourceReferences: [] }, { id: "pv", name: "Size", fieldType: "integer", isPrimaryKey: false, sourceReferences: [], validation: { min: "0" } }] },
      { id: "child", name: "Child", sourceReferences: [], fields: [{ id: "ck", name: "Ref", fieldType: "string", isPrimaryKey: true, sourceReferences: [] }, { id: "cp", name: "Parent", fieldType: "reference", isPrimaryKey: false, foreignKey: { entityId: "parent", fieldId: "pk" }, sourceReferences: [] }] },
    ],
    relationships: [{ id: "rel", fromEntityId: "parent", toEntityId: "child", cardinality: "one-to-many", sourceReferences: [] }],
    businessRules: [],
    roles: [],
    workflows: [],
    formDefinitions: [],
    tableDefinitions: [],
    dashboardDefinitions: [],
    applicationVersions: [],
    simulationScenarios: [],
    auditEvents: [],
  } as unknown as WeaveSpecDocument;
}

async function setup(doc = model()) {
  const ws = await createWorkspace(`W-${Math.random()}`);
  if (!ws.ok) throw new Error("ws");
  const p = await createProject(ws.value.id, `P-${Math.random()}`);
  if (!p.ok) throw new Error("p");
  const saved = await saveDraft(p.value.id, doc);
  if (!saved.ok) throw new Error(JSON.stringify(saved).slice(0, 300));
  const ctx: AppContext = { projectId: p.value.id, doc, actorRole: "Administrator", versionId: null };
  return { projectId: p.value.id, ctx, doc };
}
const must = <T,>(r: AppResult<T>): T => {
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
  return r.value;
};
async function row(projectId: string, id: string) {
  const d = await loadRuntimeData(projectId);
  if (!d.ok) throw new Error("data");
  return d.value.records.find((r) => r.id === id);
}
async function history(projectId: string, id: string) {
  const h = await listRecordHistory(projectId, id);
  if (!h.ok) throw new Error("history");
  return h.value;
}

describe("record history and restoration", () => {
  beforeEach(resetDb);

  it("records every create and edit with the values before and after", async () => {
    const { projectId, ctx } = await setup();
    const { id } = must(await createRecord(ctx, "parent", { Code: "A", Size: "1" }, { now: "2026-01-01T10:00:00.000Z" }));
    const r1 = await row(projectId, id);
    must(await updateRecord(ctx, "parent", id, { Size: "2" }, versionOf(r1!), { now: "2026-01-01T11:00:00.000Z" }));
    const h = await history(projectId, id);
    expect(h.map((x) => x.change)).toEqual(["created", "updated"]);
    expect(h[1]).toMatchObject({ before: { Code: "A" }, actor: "Administrator" });
    expect(String(h[1]!.before!.Size)).toBe("1");
    expect(String(h[1]!.after!.Size)).toBe("2");
  });

  it("restores earlier values as a new change, keeps every earlier entry, and writes one audit event", async () => {
    const { projectId, ctx, doc } = await setup();
    const { id } = must(await createRecord(ctx, "parent", { Code: "A", Size: "1" }, { now: "2026-01-01T10:00:00.000Z" }));
    must(await updateRecord(ctx, "parent", id, { Size: "5" }, versionOf((await row(projectId, id))!), { now: "2026-01-01T11:00:00.000Z" }));
    const created = (await history(projectId, id))[0]!;
    const preview = await previewRestore(doc, projectId, created.id, "2026-01-01T12:00:00.000Z");
    expect(preview.ok && preview.value?.changes).toEqual([{ field: "Size", current: "5", restored: "1" }]);
    expect(preview.ok && preview.value?.blocked).toEqual([]);
    const out = await restoreRecord(doc, projectId, created.id, { actor: "Editor", expectedVersion: versionOf((await row(projectId, id))!), now: "2026-01-01T12:00:00.000Z" });
    expect(out.ok).toBe(true);
    expect(String((await row(projectId, id))!.fields.Size)).toBe("1");
    const h = await history(projectId, id);
    expect(h.map((x) => x.change)).toEqual(["created", "updated", "restored"]);
    expect(h[2]!.restoredFrom).toBe(created.id);
    const audit = await listAuditEvents(projectId);
    expect(audit.ok && audit.value.filter((a) => a.actionCode === "RECORD_RESTORED").length).toBe(1);
  });

  it("refuses a restoration the current model would refuse, and changes nothing", async () => {
    const { projectId, ctx, doc } = await setup();
    const { id } = must(await createRecord(ctx, "parent", { Code: "A", Size: "1" }));
    must(await updateRecord(ctx, "parent", id, { Size: "3" }, versionOf((await row(projectId, id))!)));
    const old = (await history(projectId, id))[0]!;
    // The model has since become stricter: Size must be at least 2, so the old value 1 is no longer valid.
    const stricter = structuredClone(doc);
    stricter.entities[0]!.fields[1]!.validation = { min: "2" };
    const before = await history(projectId, id);
    const out = await restoreRecord(stricter, projectId, old.id, { actor: "Editor" });
    expect(out).toMatchObject({ ok: false, reason: "BLOCKED" });
    expect(out.ok === false && out.reason === "BLOCKED" && out.blocked[0]?.message).toMatch(/Size/);
    expect(String((await row(projectId, id))!.fields.Size)).toBe("3");
    expect(await history(projectId, id)).toEqual(before);
  });

  it("refuses a key change that would orphan records pointing at this one", async () => {
    const { projectId, ctx, doc } = await setup();
    const { id } = must(await createRecord(ctx, "parent", { Code: "A", Size: "1" }));
    must(await updateRecord(ctx, "parent", id, { Code: "B" }, versionOf((await row(projectId, id))!)));
    must(await createRecord(ctx, "child", { Ref: "C1", Parent: "B" }));
    const first = (await history(projectId, id))[0]!;
    const preview = await previewRestore(doc, projectId, first.id);
    expect(preview.ok && preview.value?.dependents).toMatch(/1 Child record/);
    const out = await restoreRecord(doc, projectId, first.id, { actor: "Editor" });
    expect(out).toMatchObject({ ok: false, reason: "BLOCKED" });
    expect((await row(projectId, id))!.fields.Code).toBe("B");
  });

  it("refuses a restoration when the record changed after the preview", async () => {
    const { projectId, ctx, doc } = await setup();
    const { id } = must(await createRecord(ctx, "parent", { Code: "A", Size: "1" }, { now: "2026-01-01T10:00:00.000Z" }));
    const seen = versionOf((await row(projectId, id))!);
    must(await updateRecord(ctx, "parent", id, { Size: "9" }, seen, { now: "2026-01-01T11:00:00.000Z" }));
    const out = await restoreRecord(doc, projectId, (await history(projectId, id))[0]!.id, { actor: "Editor", expectedVersion: seen });
    expect(out).toMatchObject({ ok: false, reason: "STALE" });
  });

  it("can bring a deleted record back with its old id, and refuses a deletion entry itself", async () => {
    const { projectId, ctx, doc } = await setup();
    const { id } = must(await createRecord(ctx, "parent", { Code: "A", Size: "4" }));
    must(await deleteRecord(ctx, "parent", id, versionOf((await row(projectId, id))!)));
    const h = await history(projectId, id);
    expect(h.map((x) => x.change)).toEqual(["created", "deleted"]);
    expect(await restoreRecord(doc, projectId, h[1]!.id, { actor: "Editor" })).toMatchObject({ ok: false, reason: "BLOCKED" });
    expect((await restoreRecord(doc, projectId, h[0]!.id, { actor: "Editor" })).ok).toBe(true);
    expect((await row(projectId, id))?.fields.Code).toBe("A");
  });

  it("keeps history append-only: a history row cannot be changed, and it goes away only with its project", async () => {
    const { projectId, ctx } = await setup();
    const { id } = must(await createRecord(ctx, "parent", { Code: "A", Size: "1" }));
    const db = await openDb();
    if (!db.ok) throw new Error("db");
    const entry = (await history(projectId, id))[0]!;
    await expect(db.value.recordRevisions.update(entry.id, { actor: "someone else" })).rejects.toThrow(/RECORD_HISTORY_IMMUTABLE/);
    expect((await history(projectId, id))[0]!.actor).toBe("Administrator");
    expect((await deleteProject(projectId)).ok).toBe(true);
    expect(await db.value.recordRevisions.where("projectId").equals(projectId).count()).toBe(0);
  });
});
