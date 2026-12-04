import { authorize } from "../../core/app/access";
import { logRevision } from "./recordHistory";
import { describeReferences, prepareRecord, referencesTo, valueToText, type AllRecords, type FieldProblem, type RecordRow } from "../../core/app/records";
import { workflowForEntity } from "../../core/app/resolve";
import { CODES } from "../../core/registry/codes";
import { newId } from "../../core/weavespec/ids";
import type { WeaveSpecDocument } from "../../core/weavespec/schema";
import { withDb, type AuditEventRow, type OperationalRecordRow, type SchemweaveDB, type WorkflowInstanceRow } from "../db";
import type { Result, StorageError } from "../errors";
import { startWorkflowInstance } from "./flow";

/**
 * Record operations of generated applications. Every operation authorizes the acting role (a local simulation, see
 * src/core/app/access.ts), validates with the canonical validators inside the transaction that writes, and writes the
 * record and its audit event together. A refused or failed operation leaves every table as it was.
 */

export interface AppContext {
  projectId: string;
  /** The configuration being run: a published version's model, or the draft. */
  doc: WeaveSpecDocument;
  actorRole: string;
  /** The published version new workflow instances start on. Null while running the draft. */
  versionId: string | null;
}

export type AppResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: string; message: string; problems: FieldProblem[] }
  | { ok: false; code: "STORAGE"; message: string; problems: FieldProblem[]; error: StorageError };

export interface AppHooks {
  /** Test seam: runs inside the transaction after the record is written and before the audit event. May throw. */
  afterRecordWritten?: () => void | Promise<void>;
}
export interface AppOptions {
  now?: string;
  hooks?: AppHooks;
}

const NOT_SAVED = "The change was not saved. Records and the activity history are unchanged.";

const refuse = <T>(code: string, message: string, problems: FieldProblem[] = []): AppResult<T> => ({ ok: false, code, message, problems });
const rowOf = (r: OperationalRecordRow): RecordRow => ({ id: r.id, entityId: r.entityId, fields: r.fields, createdAt: r.createdAt, ...(r.updatedAt ? { updatedAt: r.updatedAt } : {}) });
export const versionOf = (r: RecordRow): string => r.updatedAt ?? r.createdAt;

async function loadAll(db: SchemweaveDB, projectId: string): Promise<{ all: AllRecords; rows: OperationalRecordRow[] }> {
  const rows = await db.operationalRecords.where("projectId").equals(projectId).toArray();
  const all: Record<string, RecordRow[]> = {};
  for (const r of rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))) (all[r.entityId] ??= []).push(rowOf(r));
  return { all, rows };
}

export interface RuntimeData {
  records: RecordRow[];
  instances: WorkflowInstanceRow[];
  audit: AuditEventRow[];
}

/** Everything a generated application shows, read at one moment. */
export function loadRuntimeData(projectId: string): Promise<Result<RuntimeData>> {
  return withDb(async (db) => {
    const [rows, instances, audit] = await Promise.all([
      db.operationalRecords.where("projectId").equals(projectId).toArray(),
      db.workflowInstances.where("projectId").equals(projectId).toArray(),
      db.auditEvents.where("projectId").equals(projectId).toArray(),
    ]);
    return {
      records: rows.map(rowOf).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)),
      instances: instances.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)),
      audit: audit.sort((a, b) => a.timestamp.localeCompare(b.timestamp)),
    };
  });
}

function storageFailure<T>(error: StorageError): AppResult<T> {
  return { ok: false, code: "STORAGE", message: NOT_SAVED, problems: [], error };
}

type Inside<T> = { kind: "ok"; value: T } | { kind: "refused"; code: string; message: string; problems: FieldProblem[] };
const done = <T,>(value: T): Inside<T> => ({ kind: "ok", value });
const no = <T,>(code: string, message: string, problems: FieldProblem[] = []): Inside<T> => ({ kind: "refused", code, message, problems });

function unwrap<T>(w: Result<Inside<T>>): AppResult<T> {
  if (!w.ok) return storageFailure(w.error);
  return w.value.kind === "ok" ? { ok: true, value: w.value.value } : { ok: false, code: w.value.code, message: w.value.message, problems: w.value.problems };
}

const summary = (problems: FieldProblem[]): string => problems[0]?.message ?? "The record is not valid.";

/**
 * Creates a record. For an entity that has a workflow, this starts an instance on the pinned published version (the
 * workflow creates the record); otherwise the record is validated and stored directly.
 */
export async function createRecord(ctx: AppContext, entityId: string, values: Record<string, unknown>, options: AppOptions = {}): Promise<AppResult<{ id: string }>> {
  const now = options.now ?? new Date().toISOString();
  const auth = authorize(ctx.doc, ctx.actorRole, entityId, "create");
  if (!auth.ok) return refuse(CODES.ACCESS_DENIED, auth.message);
  const wf = workflowForEntity(ctx.doc, entityId);
  if (wf) {
    if (!ctx.versionId) return refuse(CODES.WORKFLOW_REQUIRES_PUBLICATION, `${ctx.doc.entities.find((e) => e.id === entityId)?.name ?? "These"} records start the workflow "${wf.name}". Publish the application, then create records in the published application.`);
    // The same checks as any record (field validators, keys, relationships, approved rules) run before the workflow starts,
    // and the checked values (defaults and a generated key included) are what the first submission carries.
    const entity = ctx.doc.entities.find((e) => e.id === entityId);
    const read = await withDb(async (db) => (await loadAll(db, ctx.projectId)).all);
    if (!read.ok) return storageFailure(read.error);
    const pre = prepareRecord(ctx.doc, entityId, values, { all: read.value, now });
    if (!pre.ok) return refuse(pre.code, summary(pre.problems), pre.problems);
    const data = Object.fromEntries((entity?.fields ?? []).map((f) => [f.name, valueToText(pre.fields[f.name])]));
    const out = await startWorkflowInstance(ctx.projectId, { versionId: ctx.versionId, workflowId: wf.id, actorRole: ctx.actorRole, data, eventId: newId() }, { now, ...(options.hooks?.afterRecordWritten ? { hooks: { afterInstanceWritten: options.hooks.afterRecordWritten } } : {}) });
    if (out.ok) return { ok: true, value: { id: out.instance.recordId } };
    if (out.reason === "REJECTED") return refuse(out.code, out.message, out.details.filter((d) => d !== out.message).map((message) => ({ field: null, message })));
    if (out.reason === "STORAGE") return storageFailure(out.error);
    return refuse(CODES.RECORD_NOT_FOUND, out.message);
  }
  const written = await withDb((db) =>
    db.transaction("rw", [db.operationalRecords, db.auditEvents, db.recordRevisions], async (): Promise<Inside<{ id: string }>> => {
      const { all } = await loadAll(db, ctx.projectId);
      const prepared = prepareRecord(ctx.doc, entityId, values, { all, now });
      if (!prepared.ok) return no(prepared.code, summary(prepared.problems), prepared.problems);
      const id = newId();
      await db.operationalRecords.add({ id, projectId: ctx.projectId, entityId, fields: prepared.fields, createdAt: now, updatedAt: now });
      await logRevision(db, { projectId: ctx.projectId, recordId: id, entityId, at: now, actor: ctx.actorRole, change: "created", before: null, after: prepared.fields });
      await options.hooks?.afterRecordWritten?.();
      await db.auditEvents.add({ id: newId(), projectId: ctx.projectId, timestamp: now, actor: ctx.actorRole, actionCode: CODES.RECORD_CREATED, subjectId: id });
      return done({ id });
    }),
  );
  return unwrap(written);
}

const lockedBy = async (db: SchemweaveDB, projectId: string, recordId: string): Promise<boolean> =>
  (await db.workflowInstances.where("projectId").equals(projectId).filter((r) => r.instance.recordId === recordId).count()) > 0;

/** Changes a record. Refused for a record that belongs to a workflow instance, and when the record changed since it was loaded. */
export async function updateRecord(ctx: AppContext, entityId: string, recordId: string, values: Record<string, unknown>, expectedVersion?: string, options: AppOptions = {}): Promise<AppResult<{ id: string }>> {
  const now = options.now ?? new Date().toISOString();
  const auth = authorize(ctx.doc, ctx.actorRole, entityId, "update");
  if (!auth.ok) return refuse(CODES.ACCESS_DENIED, auth.message);
  const written = await withDb((db) =>
    db.transaction("rw", [db.operationalRecords, db.auditEvents, db.workflowInstances, db.recordRevisions], async (): Promise<Inside<{ id: string }>> => {
      const row = await db.operationalRecords.get(recordId);
      if (!row || row.projectId !== ctx.projectId || row.entityId !== entityId) return no(CODES.RECORD_NOT_FOUND, "The record no longer exists. Nothing was changed.");
      if (await lockedBy(db, ctx.projectId, recordId)) return no(CODES.RECORD_LOCKED, "This record belongs to a workflow. It changes through workflow actions, not by editing.");
      if (expectedVersion !== undefined && versionOf(rowOf(row)) !== expectedVersion) return no(CODES.STALE_RECORD, "The record changed after you opened it. Reload it and try again. Nothing was saved.");
      const { all } = await loadAll(db, ctx.projectId);
      const prepared = prepareRecord(ctx.doc, entityId, values, { all, previous: rowOf(row), now });
      if (!prepared.ok) return no(prepared.code, summary(prepared.problems), prepared.problems);
      await db.operationalRecords.put({ ...row, fields: prepared.fields, updatedAt: now });
      await logRevision(db, { projectId: ctx.projectId, recordId, entityId, at: now, actor: ctx.actorRole, change: "updated", before: row.fields, after: prepared.fields });
      await options.hooks?.afterRecordWritten?.();
      await db.auditEvents.add({ id: newId(), projectId: ctx.projectId, timestamp: now, actor: ctx.actorRole, actionCode: CODES.RECORD_UPDATED, subjectId: recordId });
      return done({ id: recordId });
    }),
  );
  return unwrap(written);
}

/** Deletes a record. Refused while other records point at it, or while it belongs to a workflow instance. */
export async function deleteRecord(ctx: AppContext, entityId: string, recordId: string, expectedVersion?: string, options: AppOptions = {}): Promise<AppResult<{ id: string }>> {
  const now = options.now ?? new Date().toISOString();
  const auth = authorize(ctx.doc, ctx.actorRole, entityId, "delete");
  if (!auth.ok) return refuse(CODES.ACCESS_DENIED, auth.message);
  const entity = ctx.doc.entities.find((e) => e.id === entityId);
  const written = await withDb((db) =>
    db.transaction("rw", [db.operationalRecords, db.auditEvents, db.workflowInstances, db.recordRevisions], async (): Promise<Inside<{ id: string }>> => {
      const row = await db.operationalRecords.get(recordId);
      if (!row || row.projectId !== ctx.projectId || row.entityId !== entityId || !entity) return no(CODES.RECORD_NOT_FOUND, "The record no longer exists. Nothing was changed.");
      if (await lockedBy(db, ctx.projectId, recordId)) return no(CODES.RECORD_LOCKED, "This record belongs to a workflow, so it cannot be deleted. Its history stays with it.");
      if (expectedVersion !== undefined && versionOf(rowOf(row)) !== expectedVersion) return no(CODES.STALE_RECORD, "The record changed after you opened it. Reload it and try again. Nothing was deleted.");
      const { all } = await loadAll(db, ctx.projectId);
      const refs = referencesTo(ctx.doc, entity, rowOf(row), all);
      if (refs.length > 0) return no(CODES.REFERENCE_VIOLATION, `This record is used by ${describeReferences(refs)}. Delete or change those first. Nothing was deleted.`);
      await db.operationalRecords.delete(recordId);
      await logRevision(db, { projectId: ctx.projectId, recordId, entityId, at: now, actor: ctx.actorRole, change: "deleted", before: row.fields, after: null });
      await options.hooks?.afterRecordWritten?.();
      await db.auditEvents.add({ id: newId(), projectId: ctx.projectId, timestamp: now, actor: ctx.actorRole, actionCode: CODES.RECORD_DELETED, subjectId: recordId });
      return done({ id: recordId });
    }),
  );
  return unwrap(written);
}

