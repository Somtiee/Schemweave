import { allowPublishedVersionRemoval, withDb, type SchemweaveDB } from "./db";
import { mapDexieError, type Result, type StorageError } from "./errors";

export interface ExportOptions {
  includeOperationalRecords?: boolean;
  includeAuditEvents?: boolean;
}

export interface FullExport {
  exportFormat: "schemweave-full-export";
  workspaces: unknown[];
  projects: unknown[];
  drafts: unknown[];
  publishedVersions: unknown[];
  operationalRecords?: unknown[];
  auditEvents?: unknown[];
}

/**
 * One JSON-serializable object with every workspace, project, draft and published version.
 * Operational records and audit events are included only when selected (both off by default).
 */
export function exportAll(options: ExportOptions = {}): Promise<Result<FullExport>> {
  return withDb(async (db) => {
    const out: FullExport = {
      exportFormat: "schemweave-full-export",
      workspaces: await db.workspaces.toArray(),
      projects: await db.projects.toArray(),
      drafts: await db.drafts.toArray(),
      publishedVersions: await db.publishedVersions.toArray(),
    };
    if (options.includeOperationalRecords === true) out.operationalRecords = await db.operationalRecords.toArray();
    if (options.includeAuditEvents === true) out.auditEvents = await db.auditEvents.toArray();
    return out;
  });
}

type ScopedRows = {
  workspaces: unknown[];
  projects: unknown[];
  drafts: unknown[];
  importedDocuments: unknown[];
  documentRevisions: unknown[];
  simulationRecords: unknown[];
  operationalRecords: unknown[];
  publishedVersions: unknown[];
  auditEvents: unknown[];
  settings: unknown[];
  documentBlobs: unknown[];
  workflowInstances: unknown[];
  workflowEvents: unknown[];
  recordRevisions: unknown[];
};

const SETTING_PREFIX = (workspaceId: string) => `workspace:${workspaceId}:`;
/** Settings that belong to one project: its active version, its adopted revisions, its modeling decisions and layouts. */
const PROJECT_SETTING_PREFIXES = ["deploy", "sync", "modeling", "flow", "schedule"] as const;
const isProjectSetting = (key: string, projectIds: ReadonlySet<string>): boolean => PROJECT_SETTING_PREFIXES.some((p) => [...projectIds].some((id) => key.startsWith(`${p}:${id}:`)));

async function collectScoped(db: SchemweaveDB, workspaceId: string): Promise<ScopedRows> {
  const workspaces = await db.workspaces.where("id").equals(workspaceId).toArray();
  const projects = await db.projects.where("workspaceId").equals(workspaceId).toArray();
  const ids = projects.map((p) => p.id);
  const byProject = <T>(table: { where(index: string): { anyOf(keys: string[]): { toArray(): Promise<T[]> } } }) =>
    table.where("projectId").anyOf(ids).toArray();
  return {
    workspaces,
    projects,
    drafts: await db.drafts.where("projectId").anyOf(ids).toArray(),
    importedDocuments: await byProject(db.importedDocuments),
    documentRevisions: await byProject(db.documentRevisions),
    simulationRecords: await byProject(db.simulationRecords),
    operationalRecords: await byProject(db.operationalRecords),
    publishedVersions: await byProject(db.publishedVersions),
    auditEvents: await db.auditEvents.where("projectId").anyOf(ids).toArray(),
    settings: await db.settings.filter((s) => s.key.startsWith(SETTING_PREFIX(workspaceId)) || isProjectSetting(s.key, new Set(ids))).toArray(),
    documentBlobs: await byProject(db.documentBlobs),
    workflowInstances: await byProject(db.workflowInstances),
    workflowEvents: await byProject(db.workflowEvents),
    recordRevisions: await byProject(db.recordRevisions),
  };
}

const countRows = (rows: ScopedRows): number => Object.values(rows).reduce((n, list) => n + list.length, 0);

/** Live count of the records that deleting the workspace would remove. */
export function countWorkspaceRecords(workspaceId: string): Promise<Result<number>> {
  return withDb(async (db) => countRows(await collectScoped(db, workspaceId)));
}

export type DeleteWorkspaceResult =
  | { ok: true; removed: number }
  | { ok: false; reason: "NOT_FOUND" | "CONFIRMATION_MISMATCH"; message: string }
  | { ok: false; error: StorageError; message: string };

export interface DeleteWorkspaceHooks {
  /** Test seam: called inside the deletion transaction after each table is cleared. May throw. */
  afterTableDeleted?: (table: string) => void | Promise<void>;
}

/**
 * Deletes every record of a workspace in one transaction. Nothing is removed unless
 * `confirmedName` equals the workspace name. All scoped rows are snapshotted first; if anything
 * fails the snapshot is written back and the result states that no data was deleted.
 */
export async function deleteWorkspace(
  workspaceId: string,
  confirmedName: string,
  hooks: DeleteWorkspaceHooks = {},
): Promise<DeleteWorkspaceResult> {
  const opened = await withDb(async (db) => {
    const workspace = await db.workspaces.get(workspaceId);
    return { db, workspace };
  });
  if (!opened.ok) return { ok: false, error: opened.error, message: "No data was deleted." };
  const { db, workspace } = opened.value;
  if (!workspace) return { ok: false, reason: "NOT_FOUND", message: "The workspace was not found. No data was deleted." };
  if (workspace.name !== confirmedName) {
    return { ok: false, reason: "CONFIRMATION_MISMATCH", message: "The typed name does not match. No data was deleted." };
  }

  let snapshot: ScopedRows;
  try {
    snapshot = await collectScoped(db, workspaceId);
  } catch (e) {
    return { ok: false, error: mapDexieError(e), message: "No data was deleted." };
  }
  const removed = countRows(snapshot);
  const projectIds = (snapshot.projects as { id: string }[]).map((p) => p.id);
  const settingKeys = (snapshot.settings as { key: string }[]).map((s) => s.key);

  try {
    // Workspace deletion is the only path allowed to remove Published_Version rows.
    await allowPublishedVersionRemoval(() => db.transaction(
      "rw",
      [db.workspaces, db.projects, db.drafts, db.importedDocuments, db.documentRevisions, db.documentBlobs, db.simulationRecords, db.operationalRecords, db.publishedVersions, db.auditEvents, db.settings, db.workflowInstances, db.workflowEvents, db.recordRevisions],
      async () => {
        const step = async (table: string, run: () => Promise<unknown>) => {
          await run();
          await hooks.afterTableDeleted?.(table);
        };
        await step("recordRevisions", () => db.recordRevisions.where("projectId").anyOf(projectIds).delete());
        await step("workflowEvents", () => db.workflowEvents.where("projectId").anyOf(projectIds).delete());
        await step("workflowInstances", () => db.workflowInstances.where("projectId").anyOf(projectIds).delete());
        await step("auditEvents", () => db.auditEvents.where("projectId").anyOf(projectIds).delete());
        await step("publishedVersions", () => db.publishedVersions.where("projectId").anyOf(projectIds).delete());
        await step("operationalRecords", () => db.operationalRecords.where("projectId").anyOf(projectIds).delete());
        await step("simulationRecords", () => db.simulationRecords.where("projectId").anyOf(projectIds).delete());
        await step("documentRevisions", () => db.documentRevisions.where("projectId").anyOf(projectIds).delete());
        await step("documentBlobs", () => db.documentBlobs.where("projectId").anyOf(projectIds).delete());
        await step("importedDocuments", () => db.importedDocuments.where("projectId").anyOf(projectIds).delete());
        await step("drafts", () => db.drafts.where("projectId").anyOf(projectIds).delete());
        await step("settings", () => db.settings.bulkDelete(settingKeys));
        await step("projects", () => db.projects.where("workspaceId").equals(workspaceId).delete());
        await step("workspaces", () => db.workspaces.delete(workspaceId));
      },
    ));
    return { ok: true, removed };
  } catch (e) {
    // Dexie already aborted the transaction. Write the snapshot back anyway so the guarantee
    // "all records are restored" does not depend on abort semantics alone.
    try {
      await restore(db, snapshot);
    } catch {
      /* the original failure is the one reported */
    }
    return { ok: false, error: mapDexieError(e), message: "The deletion failed. No data was deleted." };
  }
}

async function restore(db: SchemweaveDB, snapshot: ScopedRows): Promise<void> {
  await db.transaction(
    "rw",
    [db.workspaces, db.projects, db.drafts, db.importedDocuments, db.documentRevisions, db.documentBlobs, db.simulationRecords, db.operationalRecords, db.publishedVersions, db.auditEvents, db.settings, db.workflowInstances, db.workflowEvents, db.recordRevisions],
    async () => {
      await db.workspaces.bulkPut(snapshot.workspaces as never[]);
      await db.projects.bulkPut(snapshot.projects as never[]);
      await db.drafts.bulkPut(snapshot.drafts as never[]);
      await db.importedDocuments.bulkPut(snapshot.importedDocuments as never[]);
      await db.documentRevisions.bulkPut(snapshot.documentRevisions as never[]);
      await db.documentBlobs.bulkPut(snapshot.documentBlobs as never[]);
      await db.simulationRecords.bulkPut(snapshot.simulationRecords as never[]);
      await db.operationalRecords.bulkPut(snapshot.operationalRecords as never[]);
      // Published versions that still exist must not be rewritten (the update hook forbids it); add only the missing ones.
      const existing = new Set(await db.publishedVersions.toCollection().primaryKeys());
      const missing = (snapshot.publishedVersions as { id: string }[]).filter((r) => !existing.has(r.id));
      await db.publishedVersions.bulkAdd(missing as never[]);
      await db.auditEvents.bulkPut(snapshot.auditEvents as never[]);
      await db.settings.bulkPut(snapshot.settings as never[]);
      await db.workflowInstances.bulkPut(snapshot.workflowInstances as never[]);
      await db.workflowEvents.bulkPut(snapshot.workflowEvents as never[]);
      await db.recordRevisions.bulkPut(snapshot.recordRevisions as never[]);
    },
  );
}

async function collectForProject(db: SchemweaveDB, projectId: string): Promise<ScopedRows> {
  const ids = [projectId];
  const byProject = <T>(table: { where(index: string): { anyOf(keys: string[]): { toArray(): Promise<T[]> } } }) =>
    table.where("projectId").anyOf(ids).toArray();
  return {
    workspaces: [],
    projects: await db.projects.where("id").equals(projectId).toArray(),
    drafts: await db.drafts.where("projectId").anyOf(ids).toArray(),
    importedDocuments: await byProject(db.importedDocuments),
    documentRevisions: await byProject(db.documentRevisions),
    simulationRecords: await byProject(db.simulationRecords),
    operationalRecords: await byProject(db.operationalRecords),
    publishedVersions: await byProject(db.publishedVersions),
    auditEvents: await db.auditEvents.where("projectId").anyOf(ids).toArray(),
    settings: await db.settings.filter((s) => isProjectSetting(s.key, new Set(ids))).toArray(),
    documentBlobs: await byProject(db.documentBlobs),
    workflowInstances: await byProject(db.workflowInstances),
    workflowEvents: await byProject(db.workflowEvents),
    recordRevisions: await byProject(db.recordRevisions),
  };
}

export type DeleteProjectResult =
  | { ok: true; removed: number }
  | { ok: false; reason: "NOT_FOUND"; message: string }
  | { ok: false; error: StorageError; message: string };

/**
 * Deletes one project and every row that belongs to it in a single transaction. Like workspace deletion,
 * it snapshots the rows first and writes them back if anything fails. The caller confirms with the user.
 */
export async function deleteProject(projectId: string): Promise<DeleteProjectResult> {
  const opened = await withDb(async (db) => ({ db, project: await db.projects.get(projectId) }));
  if (!opened.ok) return { ok: false, error: opened.error, message: "No data was deleted." };
  const { db, project } = opened.value;
  if (!project) return { ok: false, reason: "NOT_FOUND", message: "The project was not found. No data was deleted." };

  let snapshot: ScopedRows;
  try {
    snapshot = await collectForProject(db, projectId);
  } catch (e) {
    return { ok: false, error: mapDexieError(e), message: "No data was deleted." };
  }
  const removed = countRows(snapshot);
  try {
    await allowPublishedVersionRemoval(() =>
      db.transaction(
        "rw",
        [db.projects, db.drafts, db.importedDocuments, db.documentRevisions, db.documentBlobs, db.simulationRecords, db.operationalRecords, db.publishedVersions, db.auditEvents, db.workflowInstances, db.workflowEvents, db.recordRevisions, db.settings],
        async () => {
          await db.recordRevisions.where("projectId").equals(projectId).delete();
          await db.workflowEvents.where("projectId").equals(projectId).delete();
          await db.workflowInstances.where("projectId").equals(projectId).delete();
          await db.auditEvents.where("projectId").equals(projectId).delete();
          await db.publishedVersions.where("projectId").equals(projectId).delete();
          await db.operationalRecords.where("projectId").equals(projectId).delete();
          await db.simulationRecords.where("projectId").equals(projectId).delete();
          await db.documentRevisions.where("projectId").equals(projectId).delete();
          await db.documentBlobs.where("projectId").equals(projectId).delete();
          await db.importedDocuments.where("projectId").equals(projectId).delete();
          await db.settings.bulkDelete((snapshot.settings as { key: string }[]).map((s) => s.key));
          await db.drafts.delete(projectId);
          await db.projects.delete(projectId);
        },
      ),
    );
    return { ok: true, removed };
  } catch (e) {
    try {
      await restore(db, snapshot);
    } catch {
      /* the original failure is the one reported */
    }
    return { ok: false, error: mapDexieError(e), message: "The deletion failed. No data was deleted." };
  }
}