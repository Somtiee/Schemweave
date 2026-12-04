import { prepareRecord, referencesTo, describeReferences, valueToText, type RecordRow } from "../../core/app/records";
import type { Value } from "../../core/expression/evaluator";
import { CODES } from "../../core/registry/codes";
import { newId } from "../../core/weavespec/ids";
import type { WeaveSpecDocument } from "../../core/weavespec/schema";
import { withDb, type OperationalRecordRow, type RecordRevisionRow, type SchemweaveDB } from "../db";
import type { Result, StorageError } from "../errors";

/**
 * The value history of operational records, and restoring a record to earlier values.
 *
 * `logRevision` is called inside the transaction that writes the record, so a change and its history entry are
 * stored together or not at all. History rows are only ever added. A restoration does not remove or edit anything
 * that happened: it is one more change, validated like any edit, that names the revision whose values it restores.
 * It never touches workflow instances, approvals, notifications or anything outside the one record.
 */

export async function logRevision(db: SchemweaveDB, entry: Omit<RecordRevisionRow, "id">): Promise<void> {
  await db.recordRevisions.add({ id: newId(), ...entry });
}

export async function logRevisions(db: SchemweaveDB, entries: ReadonlyArray<Omit<RecordRevisionRow, "id">>): Promise<void> {
  if (entries.length > 0) await db.recordRevisions.bulkAdd(entries.map((e) => ({ id: newId(), ...e })));
}

/** A record's history, oldest first. */
export function listRecordHistory(projectId: string, recordId: string): Promise<Result<RecordRevisionRow[]>> {
  return withDb(async (db) => (await db.recordRevisions.where("[projectId+recordId]").equals([projectId, recordId]).toArray()).sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)));
}

export interface FieldChange {
  field: string;
  current: string;
  restored: string;
}

export interface RestorePreview {
  revision: RecordRevisionRow;
  /** Fields whose value would change, current against restored. */
  changes: FieldChange[];
  /** Whether the record exists now. A deleted record is created again with its old id. */
  exists: boolean;
  /** Records of other entities that point at this one, which a changed key would leave pointing at nothing. */
  dependents: string | null;
  /** Reasons the restoration is refused. Empty when it can be confirmed. */
  blocked: Array<{ code: string; message: string }>;
}

const text = (v: Value | undefined) => valueToText(v);

async function loadAll(db: SchemweaveDB, projectId: string) {
  const rows = await db.operationalRecords.where("projectId").equals(projectId).toArray();
  const all: Record<string, RecordRow[]> = {};
  for (const r of rows) (all[r.entityId] ??= []).push({ id: r.id, entityId: r.entityId, fields: r.fields, createdAt: r.createdAt, ...(r.updatedAt ? { updatedAt: r.updatedAt } : {}) });
  return all;
}

async function decide(db: SchemweaveDB, doc: WeaveSpecDocument, projectId: string, revisionId: string, now: string): Promise<{ preview: RestorePreview; row: OperationalRecordRow | undefined; fields: Record<string, Value> | null } | null> {
  const revision = await db.recordRevisions.get(revisionId);
  if (!revision || revision.projectId !== projectId) return null;
  const row = await db.operationalRecords.get(revision.recordId);
  const blocked: RestorePreview["blocked"] = [];
  const target = revision.after;
  const entity = doc.entities.find((e) => e.id === revision.entityId);
  if (!target) blocked.push({ code: CODES.RECORD_INVALID, message: "This entry is the deletion of the record, so it has no values to restore. Choose an entry before it." });
  if (!entity) blocked.push({ code: CODES.RECORD_NOT_FOUND, message: "The entity of this record is no longer in the model, so the record cannot be validated or restored." });
  // A record that belongs to a workflow changes only through its workflow. Restoring it would pretend an approval
  // or a completed step did not happen, so it is refused.
  if ((await db.workflowInstances.where("projectId").equals(projectId).filter((w) => w.instance.recordId === revision.recordId).count()) > 0) {
    blocked.push({ code: CODES.RECORD_LOCKED, message: "This record belongs to a workflow. Its values follow the workflow's decisions, which a restoration must not undo." });
  }
  const changes: FieldChange[] = [];
  let fields: Record<string, Value> | null = null;
  let dependents: string | null = null;
  if (target && entity) {
    const names = entity.fields.map((f) => f.name);
    // Fields that no longer exist in the model are dropped, as a typed-in edit would; they are listed so it is visible.
    const gone = Object.keys(target).filter((k) => !names.includes(k));
    const input = Object.fromEntries(Object.entries(target).filter(([k]) => names.includes(k)).map(([k, v]) => [k, text(v)]));
    const all = await loadAll(db, projectId);
    const previous = row ? { id: row.id, entityId: row.entityId, fields: row.fields, createdAt: row.createdAt, ...(row.updatedAt ? { updatedAt: row.updatedAt } : {}) } : undefined;
    const prepared = prepareRecord(doc, entity.id, input, { all, now, ...(previous ? { previous } : {}) });
    if (!prepared.ok) for (const p of prepared.problems.slice(0, 6)) blocked.push({ code: prepared.code, message: p.field ? `${p.field}: ${p.message}` : p.message });
    else fields = prepared.fields;
    for (const f of entity.fields) {
      const a = text(row?.fields[f.name]);
      const b = text((fields ?? target)[f.name]);
      if (a !== b) changes.push({ field: f.name, current: a, restored: b });
    }
    for (const g of gone) changes.push({ field: g, current: text(row?.fields[g]), restored: `${text(target[g])} (not restored: the field is no longer in the model)` });
    if (previous) {
      const refs = referencesTo(doc, entity, previous, all);
      if (refs.length > 0) dependents = describeReferences(refs);
    }
  }
  return { preview: { revision, changes, exists: !!row, dependents, blocked }, row, fields };
}

export function previewRestore(doc: WeaveSpecDocument, projectId: string, revisionId: string, now = new Date().toISOString()): Promise<Result<RestorePreview | null>> {
  return withDb(async (db) => (await decide(db, doc, projectId, revisionId, now))?.preview ?? null);
}

export type RestoreOutcome =
  | { ok: true; recordId: string; revisionId: string }
  | { ok: false; reason: "BLOCKED"; blocked: RestorePreview["blocked"] }
  | { ok: false; reason: "NOT_FOUND"; message: string }
  | { ok: false; reason: "STALE"; message: string }
  | { ok: false; reason: "STORAGE"; error: StorageError };

/**
 * Restores a record to the values of one history entry, in one transaction with its history entry and its audit
 * event. The checks run again inside the transaction, so a record that changed after the preview is refused.
 */
export async function restoreRecord(doc: WeaveSpecDocument, projectId: string, revisionId: string, options: { actor: string; expectedVersion?: string | null; now?: string }): Promise<RestoreOutcome> {
  const now = options.now ?? new Date().toISOString();
  type Inside = { kind: "ok"; recordId: string; revisionId: string } | { kind: "blocked"; blocked: RestorePreview["blocked"] } | { kind: "missing" } | { kind: "stale" };
  const written = await withDb((db) =>
    db.transaction("rw", [db.operationalRecords, db.recordRevisions, db.auditEvents, db.workflowInstances], async (): Promise<Inside> => {
      const d = await decide(db, doc, projectId, revisionId, now);
      if (!d) return { kind: "missing" };
      const version = d.row ? (d.row.updatedAt ?? d.row.createdAt) : null;
      if (options.expectedVersion !== undefined && options.expectedVersion !== version) return { kind: "stale" };
      if (d.preview.blocked.length > 0 || !d.fields) return { kind: "blocked", blocked: d.preview.blocked };
      const r = d.preview.revision;
      const next: OperationalRecordRow = d.row ? { ...d.row, fields: d.fields, updatedAt: now } : { id: r.recordId, projectId, entityId: r.entityId, fields: d.fields, createdAt: now, updatedAt: now };
      await db.operationalRecords.put(next);
      await logRevision(db, { projectId, recordId: r.recordId, entityId: r.entityId, at: now, actor: options.actor, change: "restored", before: d.row?.fields ?? null, after: d.fields, restoredFrom: r.id });
      await db.auditEvents.add({ id: newId(), projectId, timestamp: now, actor: options.actor, actionCode: CODES.RECORD_RESTORED, subjectId: r.recordId });
      return { kind: "ok", recordId: r.recordId, revisionId: r.id };
    }),
  );
  if (!written.ok) return { ok: false, reason: "STORAGE", error: written.error };
  const v = written.value;
  if (v.kind === "missing") return { ok: false, reason: "NOT_FOUND", message: "That history entry no longer exists in this project." };
  if (v.kind === "stale") return { ok: false, reason: "STALE", message: "The record changed after the preview was shown. Look at the preview again before restoring." };
  if (v.kind === "blocked") return { ok: false, reason: "BLOCKED", blocked: v.blocked };
  return { ok: true, recordId: v.recordId, revisionId: v.revisionId };
}
