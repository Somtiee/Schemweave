import Dexie, { type EntityTable } from "dexie";
import type { Value } from "../core/expression/evaluator";
import { CODES } from "../core/registry/codes";
import type { AuditEvent, DocumentRevision, ImportedDocument } from "../core/weavespec/schema";
import type { Instance } from "../core/flow/engine";
import { fail, mapDexieError, ok, type Result } from "./errors";

/** Compiled-in schema version (a positive integer). Bump together with a new `db.version(n)` block. */
export const SCHEMA_VERSION = 4;
export const DB_NAME = "schemweave";

export interface WorkspaceRow { id: string; name: string; createdAt: string }
export interface ProjectRow { id: string; workspaceId: string; name: string; createdAt: string; lastOpenedAt?: string }
export interface DraftRow { projectId: string; specText: string; updatedAt: string }
export interface ImportedDocumentRow extends ImportedDocument { projectId: string }
/**
 * A revision of an imported document. `summaryJson` (structure and counts, no content) feeds the library list.
 * `normalizedJson` (the full FusionDocument) feeds the preview. Both are optional so rows written before
 * schema version 2 remain valid; every row written by WeaveFusion has both.
 */
export interface DocumentRevisionRow extends DocumentRevision {
  projectId: string;
  summaryJson?: string;
  normalizedJson?: string;
}
/** The original file bytes of one revision, keyed by the revision id. */
export interface DocumentBlobRow { id: string; projectId: string; bytes: Uint8Array; byteSize: number }
export interface SimulationRecordRow { id: string; projectId: string; scenarioId: string; entityId: string; fields: Record<string, Value> }
/** `updatedAt` is written by generated applications on every change. Rows written earlier do not have it. */
export interface OperationalRecordRow { id: string; projectId: string; entityId: string; fields: Record<string, Value>; createdAt: string; updatedAt?: string }
export interface PublishedVersionRow {
  id: string;
  projectId: string;
  versionNumber: number;
  specText: string;
  contentHash: string;
  changeSummary: string;
  createdAt: string;
  active: boolean;
}
export interface AuditEventRow extends AuditEvent { projectId: string | null }
export interface SettingRow { key: string; value: string }
/**
 * A running workflow instance (Phase 05). It is pinned to one published version: `versionId` and the content hash
 * inside `instance` never change. Draft definitions live in `drafts`; instances never read the draft.
 */
export interface WorkflowInstanceRow {
  id: string;
  projectId: string;
  workflowId: string;
  versionId: string;
  status: string;
  instance: Instance;
  createdAt: string;
  updatedAt: string;
}
/**
 * One change to an operational record (Phase 08A): the values before and after, who made it and how. Rows are only
 * ever added, so the history of a record cannot be rewritten; a restoration is a new row that names the one it
 * restored. Records that existed before schema version 4 start their history at their first change after it.
 */
export interface RecordRevisionRow {
  id: string;
  projectId: string;
  recordId: string;
  entityId: string;
  at: string;
  actor: string;
  change: "created" | "updated" | "deleted" | "restored" | "workflow" | "migrated" | "imported";
  before: Record<string, Value> | null;
  after: Record<string, Value> | null;
  /** For a restoration: the revision whose values were restored. */
  restoredFrom?: string;
}
/** One processed event, keyed by instance and event id, so a repeated event is answered from here and applied once. */
export interface WorkflowEventRow {
  id: string;
  instanceId: string;
  projectId: string;
  eventId: string;
  processedAt: string;
  accepted: boolean;
  code: string | null;
  message: string | null;
}

let workspaceDeletionDepth = 0;

/** Internal: lets a confirmed workspace deletion remove Published_Version rows. Used only by dataManagement. */
export async function allowPublishedVersionRemoval<T>(fn: () => Promise<T>): Promise<T> {
  workspaceDeletionDepth++;
  try {
    return await fn();
  } finally {
    workspaceDeletionDepth--;
  }
}

export class SchemweaveDB extends Dexie {
  workspaces!: EntityTable<WorkspaceRow, "id">;
  projects!: EntityTable<ProjectRow, "id">;
  drafts!: EntityTable<DraftRow, "projectId">;
  importedDocuments!: EntityTable<ImportedDocumentRow, "id">;
  documentRevisions!: EntityTable<DocumentRevisionRow, "id">;
  simulationRecords!: EntityTable<SimulationRecordRow, "id">;
  operationalRecords!: EntityTable<OperationalRecordRow, "id">;
  publishedVersions!: EntityTable<PublishedVersionRow, "id">;
  auditEvents!: EntityTable<AuditEventRow, "id">;
  settings!: EntityTable<SettingRow, "key">;
  documentBlobs!: EntityTable<DocumentBlobRow, "id">;
  workflowInstances!: EntityTable<WorkflowInstanceRow, "id">;
  workflowEvents!: EntityTable<WorkflowEventRow, "id">;
  recordRevisions!: EntityTable<RecordRevisionRow, "id">;

  constructor(name = DB_NAME) {
    super(name);
    // Schema version 1 (Phase 01/02 tables). Dexie applies later versions in ascending order and keeps records.
    this.version(1).stores({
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
    });
    // Schema version 2 (WeaveFusion Phase 03): original document bytes. Existing tables are unchanged.
    this.version(2).stores({
      documentBlobs: "id, projectId",
    });
    // Schema version 3 (WeaveFlow Phase 05): running workflow instances and their processed events.
    this.version(3).stores({
      workflowInstances: "id, projectId, workflowId, status",
      workflowEvents: "id, instanceId, projectId",
    });
    // Schema version 4 (Phase 08A): the value history of operational records. Existing tables are unchanged.
    this.version(4).stores({
      recordRevisions: "id, projectId, recordId, [projectId+recordId]",
    });
    // Record history is append-only: a revision is never changed. Only deleting the whole project or workspace removes rows.
    this.recordRevisions.hook("updating", () => {
      throw new Error("RECORD_HISTORY_IMMUTABLE");
    });

    // Defense in depth: the repository exposes no update or delete for published versions,
    // and these hooks make any direct Dexie mutation fail loudly.
    this.publishedVersions.hook("updating", () => {
      throw new Error(CODES.PUBLISHED_VERSION_IMMUTABLE);
    });
    this.publishedVersions.hook("deleting", () => {
      // Only a confirmed workspace deletion may remove rows (see allowPublishedVersionRemoval).
      if (workspaceDeletionDepth === 0) throw new Error(CODES.PUBLISHED_VERSION_IMMUTABLE);
    });
  }
}

export const TABLE_NAMES = [
  "workspaces",
  "projects",
  "drafts",
  "importedDocuments",
  "documentRevisions",
  "simulationRecords",
  "operationalRecords",
  "publishedVersions",
  "auditEvents",
  "settings",
  "documentBlobs",
  "workflowInstances",
  "workflowEvents",
  "recordRevisions",
] as const;

let instance: SchemweaveDB | null = null;
let openPromise: Promise<Result<SchemweaveDB>> | null = null;

/** Lazily constructed client-side singleton. Never call this from a Server Component. */
export function getDb(): SchemweaveDB | null {
  if (typeof indexedDB === "undefined") return null;
  if (!instance) instance = new SchemweaveDB();
  return instance;
}

/**
 * Opens the database once and verifies the stored schema marker. Returns STORAGE_SCHEMA_NEWER
 * (modifying nothing) when the data was written by a newer application version.
 */
export function openDb(): Promise<Result<SchemweaveDB>> {
  if (openPromise) return openPromise;
  const attempt = (async (): Promise<Result<SchemweaveDB>> => {
    const db = getDb();
    if (!db) return fail(CODES.STORAGE_ACCESS_DENIED, "Access to browser storage was denied.");
    try {
      await db.open();
      const marker = await db.settings.get("schemaVersion");
      const stored = marker ? Number(marker.value) : 0;
      if (Number.isFinite(stored) && stored > SCHEMA_VERSION) {
        db.close();
        return fail(CODES.STORAGE_SCHEMA_NEWER, "The stored data was written by a newer version of SCHEMWEAVE.");
      }
      if (stored < SCHEMA_VERSION) await db.settings.put({ key: "schemaVersion", value: String(SCHEMA_VERSION) });
      return ok(db);
    } catch (e) {
      return { ok: false, error: mapDexieError(e) };
    }
  })();
  openPromise = attempt;
  // A failed open is not cached, so a later retry can succeed (for example after the user grants access).
  void attempt.then((r) => {
    if (!r.ok && openPromise === attempt) openPromise = null;
  });
  return attempt;
}

/** Test helper and "retry" support: closes the connection and forgets the singleton. */
export async function resetDbForTests(options: { deleteData?: boolean } = {}): Promise<void> {
  const name = instance?.name ?? DB_NAME;
  instance?.close();
  instance = null;
  openPromise = null;
  if (options.deleteData && typeof indexedDB !== "undefined") await Dexie.delete(name);
}

/** Runs `fn` against the open database and maps any thrown error to a typed StorageError. */
export async function withDb<T>(fn: (db: SchemweaveDB) => Promise<T>): Promise<Result<T>> {
  const opened = await openDb();
  if (!opened.ok) return opened;
  try {
    return ok(await fn(opened.value));
  } catch (e) {
    return { ok: false, error: mapDexieError(e) };
  }
}
