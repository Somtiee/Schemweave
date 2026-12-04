import { describe, expect, it } from "vitest";
import { fc } from "../support/fc-config";
import { arbitraryValidDocument } from "../support/arbitraries/weaveSpec";
import { loadFixture } from "../support/docs";
import { exportAll } from "../../src/storage/dataManagement";
import { loadDraftText, saveDraft } from "../../src/storage/repositories/drafts";
import { addOperationalRecords, listOperationalRecords } from "../../src/storage/repositories/operationalRecords";
import { createProject } from "../../src/storage/repositories/projects";
import { createPublishedVersion, listPublishedVersions } from "../../src/storage/repositories/publishedVersions";
import { addSimulationRecords, deleteSelectedSimulationRecords, listSimulationRecords } from "../../src/storage/repositories/simulationRecords";
import { ensureDefaultWorkspace } from "../../src/storage/repositories/workspaces";
import { resetDb } from "./support/resetDb";

async function setup() {
  await resetDb();
  const ws = await ensureDefaultWorkspace();
  if (!ws.ok) throw new Error("workspace");
  const p = await createProject(ws.value.id, "P");
  if (!p.ok) throw new Error("project");
  return p.value.id;
}

// Feature: schemweave-platform, Property 19: Simulation and Operational records never cross tables
describe("Property 19: simulation and operational records never cross tables", () => {
  it("leaves operational records, the draft and published versions unchanged", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 8 }),
        fc.array(fc.boolean(), { maxLength: 8 }),
        async (simCount, deleteFlags) => {
          const projectId = await setup();
          await saveDraft(projectId, loadFixture());
          await createPublishedVersion(projectId, loadFixture(), "v1");
          await addOperationalRecords([
            { id: "o1", projectId, entityId: "e", fields: { a: 1 }, createdAt: "2026-01-01T00:00:00.000Z" },
            { id: "o2", projectId, entityId: "e", fields: { a: 2 }, createdAt: "2026-01-01T00:00:00.000Z" },
          ]);
          const draftBefore = await loadDraftText(projectId);
          const opsBefore = await listOperationalRecords(projectId);
          const versionsBefore = await listPublishedVersions(projectId);

          const rows = Array.from({ length: simCount }, (_, i) => ({ id: `s${i}`, projectId, scenarioId: "sc", entityId: "e", fields: { i } }));
          if (rows.length > 0) await addSimulationRecords(rows);
          expect(await listOperationalRecords(projectId)).toEqual(opsBefore);

          const selected = rows.filter((_, i) => deleteFlags[i] === true).map((r) => r.id);
          await deleteSelectedSimulationRecords(projectId, selected);
          const remaining = await listSimulationRecords(projectId);
          expect(remaining.ok && remaining.value.map((r) => r.id).sort()).toEqual(rows.map((r) => r.id).filter((id) => !selected.includes(id)).sort());

          expect(await listOperationalRecords(projectId)).toEqual(opsBefore);
          expect(await loadDraftText(projectId)).toEqual(draftBefore);
          expect(await listPublishedVersions(projectId)).toEqual(versionsBefore);
          const all = await exportAll({ includeOperationalRecords: true });
          expect(all.ok && all.value.operationalRecords).toHaveLength(2);
        },
      ),
    );
  });
});

// Feature: schemweave-platform, Property 20: Draft edits never alter an existing Published_Version
describe("Property 20: draft edits never alter an existing Published_Version", () => {
  it("keeps every published version's text and hash identical through draft edits", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(arbitraryValidDocument(), { minLength: 1, maxLength: 4 }), async (edits) => {
        const projectId = await setup();
        const first = await createPublishedVersion(projectId, loadFixture(), "v1");
        const second = await createPublishedVersion(projectId, edits[0]!, "v2");
        expect(first.ok && second.ok).toBe(true);
        const before = await listPublishedVersions(projectId);
        for (const doc of edits) {
          await saveDraft(projectId, doc);
          await saveDraft(projectId, { ...doc, workspaceMeta: { ...doc.workspaceMeta, name: "edited" } });
        }
        const after = await listPublishedVersions(projectId);
        expect(after).toEqual(before);
        expect(after.ok && after.value.map((v) => [v.specText, v.contentHash])).toEqual(before.ok && before.value.map((v) => [v.specText, v.contentHash]));
      }),
    );
  });
});
