import Dexie from "dexie";
import { logRevisions } from "./recordHistory";
import { CODES } from "../../core/registry/codes";
import { analyzeImpact, type ImpactData, type ImpactRecord, type ImpactReport, type Resolution } from "../../core/sync/impact";
import { applyMigration, type MigrationPlan } from "../../core/sync/migration";
import { sha256Hex } from "../../core/weavespec/hash";
import { newId } from "../../core/weavespec/ids";
import { parseWeaveSpec } from "../../core/weavespec/parse";
import type { WeaveSpecDocument } from "../../core/weavespec/schema";
import { serializeWeaveSpec } from "../../core/weavespec/serialize";
import type { ValidationIssue } from "../../core/weavespec/validate";
import { withDb, type OperationalRecordRow, type PublishedVersionRow } from "../db";
import type { Result, StorageError } from "../errors";
import { gateDocument } from "./drafts";

/**
 * WeaveSync persistence. A revision is stored first and changes nothing; a person then reviews the proposed changes, and
 * only an explicit approval writes them. The draft, the migrated records, the pointer to the adopted revision and the
 * audit events are written in one transaction, or none of them is. Published versions are never changed: a rollback
 * publishes an earlier configuration again as a new version.
 */

const adoptedKey = (projectId: string) => `sync:${projectId}:adopted`;
const activeKey = (projectId: string) => `deploy:${projectId}:active`;
const metaKey = (projectId: string, versionId: string) => `sync:${projectId}:vmeta:${versionId}`;

export type AdoptedMap = Record<string, string>;

export function getAdopted(projectId: string): Promise<Result<AdoptedMap>> {
  return withDb(async (db) => {
    const row = await db.settings.get(adoptedKey(projectId));
    if (!row) return {};
    try {
      const v: unknown = JSON.parse(row.value);
      return v !== null && typeof v === "object" && !Array.isArray(v) ? (Object.fromEntries(Object.entries(v as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string")) as AdoptedMap) : {};
    } catch {
      return {};
    }
  });
}

/** Records and running requests, in the form the impact analysis reads. */
export function loadImpactData(projectId: string, today?: string): Promise<Result<ImpactData>> {
  return withDb(async (db) => {
    const [rows, instances] = await Promise.all([db.operationalRecords.where("projectId").equals(projectId).toArray(), db.workflowInstances.where("projectId").equals(projectId).toArray()]);
    return {
      records: rows.map((r): ImpactRecord => ({ id: r.id, entityId: r.entityId, fields: r.fields })),
      instances: instances.map((i) => ({ workflowId: i.workflowId, status: i.status, state: i.instance.state, versionId: i.versionId })),
      ...(today ? { today } : {}),
    };
  });
}

export interface SyncDocument {
  importedDocumentId: string;
  fileName: string;
  fileType: string;
  revisions: Array<{ id: string; importedAt: string; contentHash: string; structureFingerprint: string | null; hasContent: boolean }>;
  latestRevisionId: string;
  /** The revision the model currently reflects. */
  adoptedRevisionId: string;
  /** The latest revision has not been adopted or dismissed yet. */
  pending: boolean;
}

/** The documents of a project with the revision the model reflects and whether a newer one waits for review. */
export function loadSyncDocuments(projectId: string): Promise<Result<SyncDocument[]>> {
  return withDb(async (db) => {
    const [docs, revisions, draftRow, adoptedRow] = await Promise.all([
      db.importedDocuments.where("projectId").equals(projectId).toArray(),
      db.documentRevisions.where("projectId").equals(projectId).toArray(),
      db.drafts.get(projectId),
      db.settings.get(adoptedKey(projectId)),
    ]);
    let adopted: AdoptedMap = {};
    try {
      adopted = adoptedRow ? (JSON.parse(adoptedRow.value) as AdoptedMap) : {};
    } catch {
      adopted = {};
    }
    const draft = draftRow ? parseWeaveSpec(draftRow.specText).document : null;
    const out: SyncDocument[] = [];
    for (const d of docs) {
      const mine = revisions.filter((r) => r.importedDocumentId === d.id).sort((a, b) => a.importedAt.localeCompare(b.importedAt) || a.id.localeCompare(b.id));
      const latest = mine[mine.length - 1];
      if (!latest) continue;
      // Before a person adopted anything, the model reflects the revision its rules and fields cite most.
      const cited = new Map<string, number>();
      const count = (refs: Array<{ documentRevisionId: string }>) => refs.forEach((s) => cited.set(s.documentRevisionId, (cited.get(s.documentRevisionId) ?? 0) + 1));
      for (const e of draft?.entities ?? []) {
        count(e.sourceReferences);
        e.fields.forEach((f) => count(f.sourceReferences));
      }
      (draft?.businessRules ?? []).forEach((r) => count(r.sourceReferences));
      const fallback = [...mine].sort((a, b) => (cited.get(b.id) ?? 0) - (cited.get(a.id) ?? 0) || a.importedAt.localeCompare(b.importedAt))[0] as (typeof mine)[number];
      const stored = adopted[d.id];
      const adoptedId = stored && mine.some((r) => r.id === stored) ? stored : (cited.get(fallback.id) ?? 0) > 0 ? fallback.id : (mine[0] as (typeof mine)[number]).id;
      out.push({
        importedDocumentId: d.id,
        fileName: d.fileName,
        fileType: d.fileType,
        revisions: mine.map((r) => {
          let fp: string | null = null;
          try {
            fp = r.normalizedJson ? ((JSON.parse(r.normalizedJson) as { structureFingerprint?: string }).structureFingerprint ?? null) : null;
          } catch {
            fp = null;
          }
          return { id: r.id, importedAt: r.importedAt, contentHash: r.contentHash, structureFingerprint: fp, hasContent: Boolean(r.normalizedJson) };
        }),
        latestRevisionId: latest.id,
        adoptedRevisionId: adoptedId,
        pending: latest.id !== adoptedId,
      });
    }
    return out.sort((a, b) => a.fileName.localeCompare(b.fileName) || a.importedDocumentId.localeCompare(b.importedDocumentId));
  });
}

// ---------- adopting a revision ----------

export interface AdoptComputation {
  ok: true;
  doc: WeaveSpecDocument;
  plan: MigrationPlan;
  /** One audit event per reviewed change. */
  audits: Array<{ actionCode: string; subjectId: string }>;
}
export interface AdoptRefusal {
  ok: false;
  issues: Array<{ code: string; message: string; path?: string }>;
}

export type AdoptOutcome =
  | { ok: true; doc: WeaveSpecDocument; recordsChanged: number }
  | { ok: false; reason: "NOT_FOUND"; message: string }
  | { ok: false; reason: "REFUSED"; message: string; issues: Array<{ code: string; message: string; path?: string }> }
  | { ok: false; reason: "VALIDATION"; message: string; issues: ValidationIssue[] }
  | { ok: false; reason: "STORAGE"; message: string; error: StorageError };

export interface AdoptHooks {
  /** Test seam: runs inside the transaction after the draft and the records are written and before the audit events. May throw. */
  afterWrites?: () => void | Promise<void>;
}

/**
 * Writes the approved changes of a revision. `compute` runs inside the transaction on the draft and the data as they are
 * at that moment, so a change made in another tab since the review is seen, not overwritten.
 */
export async function adoptRevision(
  projectId: string,
  input: { importedDocumentId: string; revisionId: string; compute: (doc: WeaveSpecDocument, data: ImpactData) => AdoptComputation | AdoptRefusal },
  options: { actor?: string; now?: string; hooks?: AdoptHooks } = {},
): Promise<AdoptOutcome> {
  const now = options.now ?? new Date().toISOString();
  const actor = options.actor ?? "user";
  type Inside = { kind: "ok"; doc: WeaveSpecDocument; changed: number } | { kind: "none" } | { kind: "refused"; issues: AdoptRefusal["issues"] } | { kind: "invalid"; issues: ValidationIssue[] };
  const written = await withDb((db) =>
    db.transaction("rw", [db.drafts, db.operationalRecords, db.recordRevisions, db.workflowInstances, db.settings, db.auditEvents, db.documentRevisions], async (): Promise<Inside> => {
      const row = await db.drafts.get(projectId);
      const revision = await db.documentRevisions.get(input.revisionId);
      if (!row || !revision || revision.projectId !== projectId || revision.importedDocumentId !== input.importedDocumentId) return { kind: "none" };
      const parsed = parseWeaveSpec(row.specText);
      if (!parsed.document) return { kind: "invalid", issues: parsed.issues };
      const [rows, instances] = await Promise.all([db.operationalRecords.where("projectId").equals(projectId).toArray(), db.workflowInstances.where("projectId").equals(projectId).toArray()]);
      const data: ImpactData = { records: rows.map((r) => ({ id: r.id, entityId: r.entityId, fields: r.fields })), instances: instances.map((i) => ({ workflowId: i.workflowId, status: i.status, state: i.instance.state, versionId: i.versionId })), today: now.slice(0, 10) };
      const result = input.compute(parsed.document, data);
      if (!result.ok) return { kind: "refused", issues: result.issues };
      const gate = gateDocument(result.doc);
      if (!gate.ok) return { kind: "invalid", issues: gate.issues };
      const migrated = applyMigration(result.plan, rows);
      const changedRows = migrated.records.filter((r) => migrated.changedIds.includes(r.id)).map((r): OperationalRecordRow => ({ ...r, updatedAt: now }));
      if (changedRows.length > 0) {
        const before = new Map(rows.map((r) => [r.id, r.fields]));
        await db.operationalRecords.bulkPut(changedRows);
        await logRevisions(db, changedRows.map((r) => ({ projectId, recordId: r.id, entityId: r.entityId, at: now, actor, change: "migrated" as const, before: before.get(r.id) ?? null, after: r.fields })));
      }
      await db.drafts.put({ projectId, specText: serializeWeaveSpec(gate.document), updatedAt: now });
      const adoptedRow = await db.settings.get(adoptedKey(projectId));
      let adopted: AdoptedMap = {};
      try {
        adopted = adoptedRow ? (JSON.parse(adoptedRow.value) as AdoptedMap) : {};
      } catch {
        adopted = {};
      }
      await db.settings.put({ key: adoptedKey(projectId), value: JSON.stringify({ ...adopted, [input.importedDocumentId]: input.revisionId }) });
      await options.hooks?.afterWrites?.();
      const event = (actionCode: string, subjectId: string) => db.auditEvents.add({ id: newId(), projectId, timestamp: now, actor, actionCode, subjectId });
      await event(CODES.REVISION_ADOPTED, input.revisionId);
      for (const a of result.audits) await event(a.actionCode, a.subjectId);
      if (changedRows.length > 0) await event(CODES.RECORDS_MIGRATED, input.revisionId);
      return { kind: "ok", doc: gate.document, changed: changedRows.length };
    }),
  );
  if (!written.ok) return { ok: false, reason: "STORAGE", message: "The change was not saved. The draft, the records and the review state are unchanged.", error: written.error };
  const r = written.value;
  if (r.kind === "ok") return { ok: true, doc: r.doc, recordsChanged: r.changed };
  if (r.kind === "none") return { ok: false, reason: "NOT_FOUND", message: "The project or the revision was not found. Nothing was changed." };
  if (r.kind === "refused") return { ok: false, reason: "REFUSED", message: r.issues[0]?.message ?? "The change was refused.", issues: r.issues };
  return { ok: false, reason: "VALIDATION", message: "The change would leave the model invalid. Nothing was changed.", issues: r.issues };
}

/** Marks a revision as reviewed without changing the model. */
export function dismissRevision(projectId: string, importedDocumentId: string, revisionId: string, options: { actor?: string; now?: string } = {}): Promise<Result<void>> {
  const now = options.now ?? new Date().toISOString();
  return withDb(async (db) => {
    await db.transaction("rw", [db.settings, db.auditEvents, db.documentRevisions], async () => {
      const revision = await db.documentRevisions.get(revisionId);
      if (!revision || revision.projectId !== projectId || revision.importedDocumentId !== importedDocumentId) throw new Error("revision not found");
      const row = await db.settings.get(adoptedKey(projectId));
      let adopted: AdoptedMap = {};
      try {
        adopted = row ? (JSON.parse(row.value) as AdoptedMap) : {};
      } catch {
        adopted = {};
      }
      await db.settings.put({ key: adoptedKey(projectId), value: JSON.stringify({ ...adopted, [importedDocumentId]: revisionId }) });
      await db.auditEvents.add({ id: newId(), projectId, timestamp: now, actor: options.actor ?? "user", actionCode: CODES.REVISION_DISMISSED, subjectId: revisionId });
    });
  });
}

// ---------- publication gate and version notes ----------

export interface VersionNote {
  classification: string;
  parentVersion: number | null;
  kind: "publish" | "rollback";
  rolledBackTo?: number;
  items: number;
}

export function getVersionNotes(projectId: string): Promise<Result<Record<string, VersionNote>>> {
  return withDb(async (db) => {
    const rows = await db.settings.filter((s) => s.key.startsWith(`sync:${projectId}:vmeta:`)).toArray();
    const out: Record<string, VersionNote> = {};
    for (const r of rows) {
      try {
        out[r.key.slice(`sync:${projectId}:vmeta:`.length)] = JSON.parse(r.value) as VersionNote;
      } catch {
        /* a note that cannot be read is skipped; the version itself is unaffected */
      }
    }
    return out;
  });
}

export function saveVersionNote(projectId: string, versionId: string, note: VersionNote): Promise<Result<void>> {
  return withDb(async (db) => {
    await db.settings.put({ key: metaKey(projectId, versionId), value: JSON.stringify(note) });
  });
}

/** The newest published version of a project, parsed, or null. */
export async function latestPublished(projectId: string): Promise<{ row: PublishedVersionRow; doc: WeaveSpecDocument } | null> {
  const r = await withDb(async (db) => (await db.publishedVersions.where("projectId").equals(projectId).sortBy("versionNumber")).pop() ?? null);
  if (!r.ok || !r.value) return null;
  const parsed = parseWeaveSpec(r.value.specText);
  return parsed.document ? { row: r.value, doc: parsed.document } : null;
}

// ---------- rollback ----------

export type RollbackOutcome =
  | { ok: true; version: PublishedVersionRow; impact: ImpactReport }
  | { ok: false; reason: "NOT_FOUND" | "HASH" | "BLOCKED" | "NEEDS_ACKNOWLEDGEMENT"; message: string; impact?: ImpactReport; issues: ValidationIssue[] }
  | { ok: false; reason: "STORAGE"; message: string; error: StorageError };

/**
 * Makes an earlier configuration the active one by publishing it again as a new version. Nothing is deleted or
 * changed: the earlier versions, the records, the running requests and the audit events stay as they are. A rollback
 * does not reverse anything that was decided under the later configuration.
 */
export async function rollbackToVersion(
  projectId: string,
  targetVersionId: string,
  options: { actor?: string; now?: string; acknowledge?: boolean; restoreDraft?: boolean; resolutions?: Record<string, Resolution>; hooks?: { afterVersionWritten?: () => void | Promise<void> } } = {},
): Promise<RollbackOutcome> {
  const now = options.now ?? new Date().toISOString();
  const actor = options.actor ?? "user";
  const loaded = await withDb(async (db) => {
    const target = await db.publishedVersions.get(targetVersionId);
    const versions = await db.publishedVersions.where("projectId").equals(projectId).sortBy("versionNumber");
    const active = (await db.settings.get(activeKey(projectId)))?.value ?? null;
    return { target: target ?? null, versions, active };
  });
  if (!loaded.ok) return { ok: false, reason: "STORAGE", message: "The versions could not be read. Nothing was changed.", error: loaded.error };
  const { target, versions, active } = loaded.value;
  if (!target || target.projectId !== projectId) return { ok: false, reason: "NOT_FOUND", message: "That version does not exist. Nothing was changed.", issues: [] };
  if ((await sha256Hex(target.specText)) !== target.contentHash) return { ok: false, reason: "HASH", message: `Version ${target.versionNumber} does not match its content hash, so it is not restored. Nothing was changed.`, issues: [{ code: CODES.VERSION_HASH_MISMATCH, severity: "error", path: "$", message: "the stored version does not match its hash" }] };
  const targetDoc = parseWeaveSpec(target.specText).document;
  if (!targetDoc) return { ok: false, reason: "HASH", message: `Version ${target.versionNumber} could not be read. Nothing was changed.`, issues: [] };
  const current = versions.find((v) => v.id === active) ?? versions[versions.length - 1];
  const currentDoc = current ? parseWeaveSpec(current.specText).document : null;
  const data = await loadImpactData(projectId, now.slice(0, 10));
  if (!data.ok) return { ok: false, reason: "STORAGE", message: "The data could not be read. Nothing was changed.", error: data.error };
  const impact = currentDoc ? analyzeImpact(currentDoc, targetDoc, data.value, options.resolutions ?? {}) : null;
  const unsupported = impact?.items.filter((i) => i.classification === "unsupported") ?? [];
  if (impact && unsupported.length > 0) {
    return { ok: false, reason: "BLOCKED", message: `The rollback is blocked: ${unsupported[0]?.title}. ${unsupported[0]?.detail}`, impact, issues: unsupported.map((i) => ({ code: CODES.ROLLBACK_BLOCKED, severity: "error" as const, path: "$", message: `${i.title}. ${i.detail}` })) };
  }
  const breaking = impact?.items.filter((i) => i.classification === "potentiallyBreaking") ?? [];
  if (impact && breaking.length > 0 && options.acknowledge !== true) {
    return { ok: false, reason: "NEEDS_ACKNOWLEDGEMENT", message: `The rollback needs your confirmation: ${breaking.length} item${breaking.length === 1 ? "" : "s"} may not fit.`, impact, issues: breaking.map((i) => ({ code: CODES.ROLLBACK_BLOCKED, severity: "warning" as const, path: "$", message: `${i.title}. ${i.detail}` })) };
  }
  const gate = gateDocument(targetDoc);
  if (!gate.ok) return { ok: false, reason: "BLOCKED", message: "The earlier configuration is not valid in this version. Nothing was changed.", issues: gate.issues };
  const specText = serializeWeaveSpec(gate.document);
  const contentHash = await sha256Hex(specText);
  const summary = `Rollback to version ${target.versionNumber}: ${target.changeSummary}`.slice(0, 500);
  const written = await withDb((db) =>
    db.transaction("rw", [db.publishedVersions, db.settings, db.auditEvents, db.drafts], async () => {
      const last = await db.publishedVersions.where("[projectId+versionNumber]").between([projectId, Dexie.minKey], [projectId, Dexie.maxKey]).last();
      const row: PublishedVersionRow = { id: newId(), projectId, versionNumber: (last?.versionNumber ?? 0) + 1, specText, contentHash, changeSummary: summary, createdAt: now, active: false };
      await db.publishedVersions.add(row);
      await options.hooks?.afterVersionWritten?.();
      await db.settings.put({ key: activeKey(projectId), value: row.id });
      await db.settings.put({ key: metaKey(projectId, row.id), value: JSON.stringify({ classification: impact?.classification ?? "none", parentVersion: current?.versionNumber ?? null, kind: "rollback", rolledBackTo: target.versionNumber, items: impact?.items.length ?? 0 } satisfies VersionNote) });
      if (options.restoreDraft === true) await db.drafts.put({ projectId, specText, updatedAt: now });
      const event = (actionCode: string, subjectId: string) => db.auditEvents.add({ id: newId(), projectId, timestamp: now, actor, actionCode, subjectId });
      await event(CODES.PUBLISH_CREATED, row.id);
      await event(CODES.VERSION_ACTIVATED, row.id);
      await event(CODES.CONFIG_ROLLED_BACK, row.id);
      return row;
    }),
  );
  if (!written.ok) return { ok: false, reason: "STORAGE", message: "The rollback was not saved. Every version, the active version and the draft are unchanged.", error: written.error };
  return { ok: true, version: written.value, impact: impact ?? analyzeImpact(targetDoc, targetDoc, data.value) };
}
