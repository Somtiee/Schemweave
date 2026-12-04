import { extractionSummary } from "../../core/fusion";
import { logRevisions } from "./recordHistory";
import type { FusionDocument } from "../../core/fusion/types";
import { seedRecords, type SeedReport } from "../../core/demo/seed";
import { remapSourceIds } from "../../core/port/remap";
import { newId } from "../../core/weavespec/ids";
import { serializeWeaveSpec } from "../../core/weavespec/serialize";
import type { WeaveSpecDocument } from "../../core/weavespec/schema";
import { deleteProject } from "../dataManagement";
import { withDb, type ProjectRow } from "../db";
import type { Result } from "../errors";
import { gateDocument } from "./drafts";
import type { CreateFromImportResult } from "./projects";
import { ensureDefaultWorkspace } from "./workspaces";

/**
 * Demo projects are the ones the demo gallery built. Building one writes a marker in the settings table; the reset
 * removes only the projects that carry a marker. A project the user created has no marker, so it cannot be removed here.
 */

const PREFIX = "demo:project:";

export interface DemoProjectMark {
  projectId: string;
  demoId: string;
}

export function markDemoProject(projectId: string, demoId: string): Promise<Result<void>> {
  return withDb(async (db) => {
    await db.settings.put({ key: `${PREFIX}${projectId}`, value: demoId });
  });
}

export function listDemoProjects(): Promise<Result<DemoProjectMark[]>> {
  return withDb(async (db) =>
    (await db.settings.filter((s) => s.key.startsWith(PREFIX)).toArray()).map((s) => ({ projectId: s.key.slice(PREFIX.length), demoId: s.value })),
  );
}

export interface DemoReset {
  removed: number;
  /** Marked projects that could not be removed. Their markers stay, so the next reset can try again. */
  failed: number;
}

/** Removes every marked demo project and its marker. Unmarked projects are never read or changed here. */
export async function resetDemoProjects(): Promise<{ ok: true; reset: DemoReset } | { ok: false; message: string }> {
  const listed = await listDemoProjects();
  if (!listed.ok) return { ok: false, message: "The demo projects could not be read. Nothing was removed." };
  let removed = 0;
  let failed = 0;
  for (const mark of listed.value) {
    const out = await deleteProject(mark.projectId);
    const gone = out.ok || ("reason" in out && out.reason === "NOT_FOUND");
    if (gone) {
      removed += out.ok ? 1 : 0;
      await withDb(async (db) => {
        await db.settings.delete(`${PREFIX}${mark.projectId}`);
      });
    } else failed++;
  }
  return { ok: true, reset: { removed, failed } };
}

/** A source document of a demo: its original bytes and what the importer read from them. */
export interface DemoStoredSource {
  fileName: string;
  bytes: Uint8Array;
  document: FusionDocument;
}

/**
 * Creates the project of a demo build with its documents, so the library, the history page and the revision upload
 * work on a demo exactly as they do on a project built by hand. The project, its draft, each document, each revision,
 * the original bytes and the demo marker are written in one transaction: either all of them exist or none does.
 * Document and revision ids are scoped to the new project, so building a demo twice, or two demos that share a file
 * name, never overwrite each other.
 */
export type CreateBuiltResult = Extract<CreateFromImportResult, { ok: true }> & { seeded: SeedReport } | Exclude<CreateFromImportResult, { ok: true }>;

export async function createBuiltProject(doc: WeaveSpecDocument, sources: readonly DemoStoredSource[], demoId: string | null, workspaceId?: string): Promise<CreateBuiltResult> {
  const projectId = newId();
  const remapped = remapSourceIds(doc, projectId);
  const gate = gateDocument(remapped.doc);
  if (!gate.ok) return { ok: false, issues: gate.issues };
  const workspace = workspaceId ? { ok: true as const, value: { id: workspaceId } } : await ensureDefaultWorkspace();
  if (!workspace.ok) return { ok: false, error: workspace.error };

  const now = new Date().toISOString();
  // Starting records come from the data tables, checked by the same rules as the generated application.
  const seedSources = gate.document.documentRevisions.flatMap((rev) => {
    const meta = gate.document.importedDocuments.find((d) => d.id === rev.importedDocumentId);
    const source = meta ? sources.find((s) => s.fileName === meta.fileName) : undefined;
    return source ? [{ revisionId: rev.id, document: source.document }] : [];
  });
  const seeded = seedRecords(gate.document, seedSources, now);
  const project: ProjectRow = { id: projectId, workspaceId: workspace.value.id, name: (gate.document.workspaceMeta.name || "Demo").slice(0, 64), createdAt: now };
  const specText = serializeWeaveSpec(gate.document);
  const written = await withDb((db) =>
    db.transaction("rw", [db.projects, db.drafts, db.operationalRecords, db.recordRevisions, db.importedDocuments, db.documentRevisions, db.documentBlobs, db.settings], async () => {
      await db.projects.add(project);
      await db.drafts.add({ projectId, specText, updatedAt: now });
      if (seeded.records.length > 0) {
        const rows = seeded.records.map((r) => ({ id: newId(), projectId, entityId: r.entityId, fields: r.fields, createdAt: now, updatedAt: now }));
        await db.operationalRecords.bulkAdd(rows);
        await logRevisions(db, rows.map((r) => ({ projectId, recordId: r.id, entityId: r.entityId, at: now, actor: "import", change: "imported" as const, before: null, after: r.fields })));
      }
      for (const meta of gate.document.importedDocuments) {
        const source = sources.find((s) => s.fileName === meta.fileName);
        if (!source) continue;
        await db.importedDocuments.add({ ...meta, projectId });
        for (const rev of gate.document.documentRevisions.filter((r) => r.importedDocumentId === meta.id)) {
          await db.documentRevisions.add({
            ...rev,
            projectId,
            summaryJson: JSON.stringify(extractionSummary(source.document)),
            normalizedJson: JSON.stringify(source.document),
          });
          await db.documentBlobs.add({ id: rev.id, projectId, bytes: source.bytes, byteSize: source.bytes.byteLength });
        }
      }
      // Only a demo gets a marker. A project built from a person's own documents has none, so the demo reset cannot reach it.
      if (demoId !== null) await db.settings.put({ key: `${PREFIX}${projectId}`, value: demoId });
    }),
  );
  return written.ok ? { ok: true, project, seeded } : { ok: false, error: written.error };
}

/** A demo build: the same as createBuiltProject, with the marker that lets the demo reset find it. */
export const createDemoProject = (doc: WeaveSpecDocument, sources: readonly DemoStoredSource[], demoId: string, workspaceId?: string): Promise<CreateBuiltResult> => createBuiltProject(doc, sources, demoId, workspaceId);
