import { CURRENT_SPEC_VERSION, type WeaveSpecDocument } from "../../core/weavespec/schema";
import { newId } from "../../core/weavespec/ids";
import { serializeWeaveSpec } from "../../core/weavespec/serialize";
import { withDb, type ProjectRow, type SchemweaveDB } from "../db";
import type { Result } from "../errors";
import { gateDocument } from "./drafts";
import { ensureDefaultWorkspace } from "./workspaces";

/** A minimal valid, empty WeaveSpec_Document for a new project. */
export function emptyDocument(name: string): WeaveSpecDocument {
  return {
    specVersion: CURRENT_SPEC_VERSION,
    workspaceMeta: { id: newId(), name },
    importedDocuments: [],
    documentRevisions: [],
    entities: [],
    relationships: [],
    businessRules: [],
    roles: [],
    workflows: [],
    formDefinitions: [],
    tableDefinitions: [],
    dashboardDefinitions: [],
    applicationVersions: [],
    simulationScenarios: [],
    auditEvents: [],
  };
}

async function insertProject(db: SchemweaveDB, workspaceId: string, name: string, doc: WeaveSpecDocument): Promise<ProjectRow> {
  const now = new Date().toISOString();
  const row: ProjectRow = { id: newId(), workspaceId, name, createdAt: now };
  const specText = serializeWeaveSpec(doc);
  await db.transaction("rw", db.projects, db.drafts, async () => {
    await db.projects.add(row);
    await db.drafts.add({ projectId: row.id, specText, updatedAt: now });
  });
  return row;
}

/** Creates a project and its one draft in a single transaction. */
export function createProject(workspaceId: string, name: string): Promise<Result<ProjectRow>> {
  return withDb((db) => insertProject(db, workspaceId, name, emptyDocument(name)));
}

export function listProjects(workspaceId?: string): Promise<Result<ProjectRow[]>> {
  return withDb((db) =>
    workspaceId === undefined ? db.projects.toArray() : db.projects.where("workspaceId").equals(workspaceId).toArray(),
  );
}

export type CreateFromImportResult =
  | { ok: true; project: ProjectRow }
  | { ok: false; error: import("../errors").StorageError; issues?: undefined }
  | { ok: false; issues: import("../../core/weavespec/validate").ValidationIssue[]; error?: undefined };

/**
 * Creates a NEW project (new unique id) in the active workspace from an imported document.
 * Existing projects are never touched. The document is re-gated before anything is written.
 */
export async function createFromImport(doc: WeaveSpecDocument, workspaceId?: string): Promise<CreateFromImportResult> {
  const gate = gateDocument(doc);
  if (!gate.ok) return { ok: false, issues: gate.issues };
  const workspace = workspaceId ? { ok: true as const, value: { id: workspaceId } } : await ensureDefaultWorkspace();
  if (!workspace.ok) return { ok: false, error: workspace.error };
  const created = await withDb((db) => insertProject(db, workspace.value.id, gate.document.workspaceMeta.name || "Imported project", gate.document));
  return created.ok ? { ok: true, project: created.value } : { ok: false, error: created.error };
}

export function getProject(id: string): Promise<Result<ProjectRow | null>> {
  return withDb(async (db) => (await db.projects.get(id)) ?? null);
}

export const MAX_PROJECT_NAME = 64;

/** Trims and validates a project name. Returns an error message, or null when the name is acceptable. */
export function projectNameError(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed.length === 0) return "Enter a project name.";
  if (trimmed.length > MAX_PROJECT_NAME) return `Use at most ${MAX_PROJECT_NAME} characters.`;
  return null;
}

export function renameProject(id: string, name: string): Promise<Result<ProjectRow>> {
  return withDb(async (db) => {
    const trimmed = name.trim();
    await db.projects.update(id, { name: trimmed });
    const row = await db.projects.get(id);
    if (!row) throw new Error("project not found");
    return row;
  });
}

/** Marks a project as opened now. Used for the recent projects list. */
export function touchProject(id: string): Promise<Result<void>> {
  return withDb(async (db) => {
    await db.projects.update(id, { lastOpenedAt: new Date().toISOString() });
  });
}

/** Copies a project and its draft into a new project named "<name> copy". Published versions and records are not copied. */
export function duplicateProject(id: string): Promise<Result<ProjectRow>> {
  return withDb((db) =>
    db.transaction("rw", db.projects, db.drafts, async () => {
      const source = await db.projects.get(id);
      const draft = await db.drafts.get(id);
      if (!source || !draft) throw new Error("project not found");
      const now = new Date().toISOString();
      const copy: ProjectRow = {
        id: newId(),
        workspaceId: source.workspaceId,
        name: `${source.name} copy`.slice(0, MAX_PROJECT_NAME),
        createdAt: now,
        lastOpenedAt: now,
      };
      await db.projects.add(copy);
      await db.drafts.add({ projectId: copy.id, specText: draft.specText, updatedAt: now });
      return copy;
    }),
  );
}

/** Creates a project from a validated document (for example the synthetic sample). */
export async function createProjectFromDocument(workspaceId: string, name: string, doc: WeaveSpecDocument): Promise<CreateFromImportResult> {
  const gate = gateDocument(doc);
  if (!gate.ok) return { ok: false, issues: gate.issues };
  const created = await withDb((db) => insertProject(db, workspaceId, name, gate.document));
  return created.ok ? { ok: true, project: created.value } : { ok: false, error: created.error };
}