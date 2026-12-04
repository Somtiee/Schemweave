import { beforeEach, describe, expect, it } from "vitest";
import { deleteProject } from "../../src/storage/dataManagement";
import { loadDraftText } from "../../src/storage/repositories/drafts";
import { appendAuditEvent } from "../../src/storage/repositories/auditEvents";
import { addOperationalRecords, listOperationalRecords } from "../../src/storage/repositories/operationalRecords";
import {
  createProject,
  createProjectFromDocument,
  duplicateProject,
  getProject,
  listProjects,
  projectNameError,
  renameProject,
  touchProject,
} from "../../src/storage/repositories/projects";
import { createPublishedVersion, listPublishedVersions } from "../../src/storage/repositories/publishedVersions";
import { getSetting, setSetting } from "../../src/storage/repositories/settings";
import { createWorkspace } from "../../src/storage/repositories/workspaces";
import { serializeWeaveSpec } from "../../src/core/weavespec/serialize";
import { loadFixture } from "../support/docs";
import { resetDb } from "./support/resetDb";

async function setup() {
  const ws = await createWorkspace("W");
  if (!ws.ok) throw new Error("workspace");
  const a = await createProject(ws.value.id, "Alpha");
  const b = await createProject(ws.value.id, "Beta");
  if (!a.ok || !b.ok) throw new Error("projects");
  return { workspaceId: ws.value.id, a: a.value, b: b.value };
}

describe("project management", () => {
  beforeEach(resetDb);

  it("validates names: 1 to 64 characters after trimming", () => {
    expect(projectNameError("")).not.toBeNull();
    expect(projectNameError("   ")).not.toBeNull();
    expect(projectNameError("a")).toBeNull();
    expect(projectNameError(`  ${"x".repeat(64)}  `)).toBeNull();
    expect(projectNameError("x".repeat(65))).not.toBeNull();
  });

  it("renames a project and keeps it after a fresh read", async () => {
    const { a } = await setup();
    const renamed = await renameProject(a.id, "  Alpha two  ");
    expect(renamed.ok && renamed.value.name).toBe("Alpha two");
    expect((await getProject(a.id)).ok && ((await getProject(a.id)) as { value: { name: string } }).value.name).toBe("Alpha two");
  });

  it("fails to rename a missing project with a typed error and no row", async () => {
    await setup();
    const r = await renameProject("missing", "x");
    expect(r.ok).toBe(false);
    expect((await getProject("missing")).ok && ((await getProject("missing")) as { value: unknown }).value).toBeNull();
  });

  it("duplicates a project with a new id, a copy name and an identical draft, without copying versions", async () => {
    const { a } = await setup();
    await createPublishedVersion(a.id, loadFixture(), "v1");
    const copy = await duplicateProject(a.id);
    if (!copy.ok) throw new Error("duplicate");
    expect(copy.value.id).not.toBe(a.id);
    expect(copy.value.name).toBe("Alpha copy");
    expect(copy.value.workspaceId).toBe(a.workspaceId);
    expect(await loadDraftText(copy.value.id)).toEqual(await loadDraftText(a.id));
    const versions = await listPublishedVersions(copy.value.id);
    expect(versions.ok && versions.value).toEqual([]);
    const all = await listProjects(a.workspaceId);
    expect(all.ok && all.value).toHaveLength(3);
  });

  it("deletes one project and all of its rows, leaving every other project untouched", async () => {
    const { a, b } = await setup();
    for (const p of [a, b]) {
      await createPublishedVersion(p.id, loadFixture(), "v1");
      await addOperationalRecords([{ id: `op-${p.id}`, projectId: p.id, entityId: "e", fields: {}, createdAt: "2026-01-01T00:00:00.000Z" }]);
      await appendAuditEvent({ id: `au-${p.id}`, projectId: p.id, timestamp: "2026-01-01T00:00:00.000Z", actor: "t", actionCode: "X", subjectId: p.id });
    }
    const removed = await deleteProject(a.id);
    // project, draft, published version, operational record, its history entry (Phase 08A), audit event
    expect(removed).toEqual({ ok: true, removed: 6 });
    expect((await getProject(a.id)).ok && ((await getProject(a.id)) as { value: unknown }).value).toBeNull();
    expect(await loadDraftText(a.id)).toEqual({ ok: true, value: null });
    expect(await listPublishedVersions(a.id)).toEqual({ ok: true, value: [] });
    const other = await listPublishedVersions(b.id);
    expect(other.ok && other.value).toHaveLength(1);
    expect((await listOperationalRecords(b.id)).ok).toBe(true);
    const ops = await listOperationalRecords(b.id);
    expect(ops.ok && ops.value).toHaveLength(1);
    expect((await loadDraftText(b.id)).ok).toBe(true);
  });

  it("reports NOT_FOUND when deleting a missing project", async () => {
    await setup();
    expect(await deleteProject("missing")).toMatchObject({ ok: false, reason: "NOT_FOUND" });
  });

  it("creates a project from a validated document and rejects an invalid one", async () => {
    const { workspaceId } = await setup();
    const doc = loadFixture();
    const created = await createProjectFromDocument(workspaceId, "From sample", doc);
    if (!created.ok) throw new Error("create");
    expect(await loadDraftText(created.project.id)).toEqual({ ok: true, value: serializeWeaveSpec(doc) });
    const bad = loadFixture();
    bad.entities[0]!.fields.forEach((f) => (f.isPrimaryKey = false));
    const rejected = await createProjectFromDocument(workspaceId, "Bad", bad);
    expect(rejected.ok).toBe(false);
    const all = await listProjects(workspaceId);
    expect(all.ok && all.value.map((p) => p.name).sort()).toEqual(["Alpha", "Beta", "From sample"]);
  });

  it("records when a project was last opened and persists preferences", async () => {
    const { a } = await setup();
    expect((await getProject(a.id)).ok && ((await getProject(a.id)) as { value: { lastOpenedAt?: string } }).value.lastOpenedAt).toBeUndefined();
    await touchProject(a.id);
    const opened = await getProject(a.id);
    expect(opened.ok && typeof opened.value?.lastOpenedAt).toBe("string");
    await setSetting("activeProjectId", a.id);
    await setSetting("pref:sidebarCollapsed", "true");
    expect(await getSetting("activeProjectId")).toEqual({ ok: true, value: a.id });
    expect(await getSetting("pref:sidebarCollapsed")).toEqual({ ok: true, value: "true" });
  });
});
