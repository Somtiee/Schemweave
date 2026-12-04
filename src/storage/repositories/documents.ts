import { addImportToDraft, importRecords } from "../../core/fusion/weavespec";
import { extractionSummary, type ExtractionSummary } from "../../core/fusion/summary";
import type { FusionDocument } from "../../core/fusion/types";
import { newId } from "../../core/weavespec/ids";
import { parseWeaveSpec } from "../../core/weavespec/parse";
import type { Entity, WeaveSpecDocument } from "../../core/weavespec/schema";
import { serializeWeaveSpec } from "../../core/weavespec/serialize";
import type { ValidationIssue } from "../../core/weavespec/validate";
import { withDb, type SchemweaveDB } from "../db";
import type { Result, StorageError } from "../errors";
import { gateDocument, loadDraft, saveDraft, type DraftSaveResult } from "./drafts";

/**
 * Adds an entity built from an imported table to the project draft. `saveDraft` validates the whole draft first,
 * so an entity that breaks the model is refused and the stored draft stays as it was.
 */
export async function addEntityToDraft(projectId: string, entity: Entity): Promise<DraftSaveResult> {
  const loaded = await loadDraft(projectId);
  if (!loaded.ok) return { ok: false, error: loaded.error };
  if (!loaded.value?.document) return { ok: false, issues: loaded.value?.issues ?? [] };
  return saveDraft(projectId, { ...loaded.value.document, entities: [...loaded.value.document.entities, entity] });
}

/**
 * Imported documents of a project: the library list, previews, original bytes, revisions, rename and delete.
 * Every write that changes a document also changes the project's WeaveSpec draft, and both happen in one
 * transaction. The draft is validated before anything is written, so a rejected change leaves storage as it was.
 */

export const MAX_DOCUMENT_NAME = 256;

export interface LibraryEntry {
  importedDocumentId: string;
  fileName: string;
  fileType: string;
  revisionCount: number;
  /** The latest revision. */
  revisionId: string;
  contentHash: string;
  byteSize: number;
  importedAt: string;
  summary: ExtractionSummary | null;
}

export interface DocumentDetail {
  entry: LibraryEntry;
  /** The full normalized document of the latest revision, for the preview. Null when it is not stored. */
  document: FusionDocument | null;
  revisions: Array<{ id: string; importedAt: string; contentHash: string }>;
}

export type CommitTarget = { kind: "new" } | { kind: "revision"; importedDocumentId: string };

export interface CommitImportInput {
  projectId: string;
  document: FusionDocument;
  bytes: Uint8Array;
  target: CommitTarget;
  /** Entities created from confirmed column mappings. They join the draft in the same commit. */
  entities?: Entity[];
  /**
   * The id of the revision being stored. A caller that builds entities from this file must know the id before
   * the commit, because each source reference names its revision. Generated when omitted.
   */
  revisionId?: string;
  /** ISO timestamp for the revision. Injected so tests do not depend on the clock. */
  now?: string;
  /** An audit event written in the same transaction as the revision. Its subject is the revision. */
  audit?: { actor: string; actionCode: string };
}

export type CommitImportResult =
  | { ok: true; importedDocumentId: string; revisionId: string }
  | { ok: false; reason: "DOCUMENT_ALREADY_IMPORTED"; code: "DOCUMENT_ALREADY_IMPORTED"; importedDocumentId: string; message: string }
  | { ok: false; reason: "NOT_FOUND"; message: string }
  | { ok: false; reason: "VALIDATION"; message: string; issues: ValidationIssue[] }
  | { ok: false; reason: "STORAGE"; message: string; error: StorageError };

export type MutationResult =
  | { ok: true }
  | { ok: false; reason: "NOT_FOUND" | "INVALID_NAME"; message: string }
  | { ok: false; reason: "VALIDATION"; message: string; issues: ValidationIssue[] }
  | { ok: false; reason: "STORAGE"; message: string; error: StorageError };

const STORAGE_MESSAGE = "The change was not saved. Previously stored data is unchanged.";

function parseSummary(text: string | undefined): ExtractionSummary | null {
  if (!text) return null;
  try {
    return JSON.parse(text) as ExtractionSummary;
  } catch {
    return null;
  }
}

/** Sorts revisions oldest first; ties are broken by id so the order is the same on every read. */
function byRevisionOrder<T extends { importedAt: string; id: string }>(a: T, b: T): number {
  return a.importedAt.localeCompare(b.importedAt) || a.id.localeCompare(b.id);
}

/** Library entries for a project, sorted by file name. */
export function listDocuments(projectId: string): Promise<Result<LibraryEntry[]>> {
  return withDb(async (db) => {
    const docs = await db.importedDocuments.where("projectId").equals(projectId).toArray();
    const revisions = await db.documentRevisions.where("projectId").equals(projectId).toArray();
    const entries: LibraryEntry[] = [];
    for (const doc of docs) {
      const mine = revisions.filter((r) => r.importedDocumentId === doc.id).sort(byRevisionOrder);
      const latest = mine[mine.length - 1];
      if (!latest) continue;
      const summary = parseSummary(latest.summaryJson);
      entries.push({
        importedDocumentId: doc.id,
        fileName: doc.fileName,
        fileType: doc.fileType,
        revisionCount: mine.length,
        revisionId: latest.id,
        contentHash: latest.contentHash,
        byteSize: summary?.byteSize ?? doc.byteSize,
        importedAt: latest.importedAt,
        summary,
      });
    }
    return entries.sort((a, b) => a.fileName.localeCompare(b.fileName) || a.importedDocumentId.localeCompare(b.importedDocumentId));
  });
}

/** One document with its latest normalized content, for the preview. Null when the document does not exist in the project. */
export function getDocumentDetail(projectId: string, importedDocumentId: string): Promise<Result<DocumentDetail | null>> {
  return withDb(async (db) => {
    const doc = await db.importedDocuments.get(importedDocumentId);
    if (!doc || doc.projectId !== projectId) return null;
    const revisions = (await db.documentRevisions.where("importedDocumentId").equals(importedDocumentId).toArray()).sort(byRevisionOrder);
    const latest = revisions[revisions.length - 1];
    if (!latest) return null;
    let document: FusionDocument | null = null;
    if (latest.normalizedJson) {
      try {
        document = JSON.parse(latest.normalizedJson) as FusionDocument;
      } catch {
        document = null;
      }
    }
    const summary = parseSummary(latest.summaryJson);
    return {
      entry: {
        importedDocumentId: doc.id,
        fileName: doc.fileName,
        fileType: doc.fileType,
        revisionCount: revisions.length,
        revisionId: latest.id,
        contentHash: latest.contentHash,
        byteSize: summary?.byteSize ?? doc.byteSize,
        importedAt: latest.importedAt,
        summary,
      },
      document,
      revisions: revisions.map((r) => ({ id: r.id, importedAt: r.importedAt, contentHash: r.contentHash })),
    };
  });
}

/** The original bytes of one revision, or null when they are not stored. */
export function getOriginalBytes(revisionId: string): Promise<Result<Uint8Array | null>> {
  return withDb(async (db) => (await db.documentBlobs.get(revisionId))?.bytes ?? null);
}

/**
 * Stores a new document, or a new revision of an existing one, with its draft changes. A file whose content
 * hash is already stored in the project is not stored again.
 */
export async function commitImport(input: CommitImportInput): Promise<CommitImportResult> {
  const now = input.now ?? new Date().toISOString();
  // Everything expensive happens before the transaction opens.
  const normalizedJson = JSON.stringify(input.document);
  const summaryJson = JSON.stringify(extractionSummary(input.document));
  const contentHash = input.document.contentHash;

  const outcome = await withDb((db) =>
    db.transaction("rw", [db.drafts, db.importedDocuments, db.documentRevisions, db.documentBlobs, db.auditEvents], async (): Promise<CommitOutcome> => {
      const { projectId } = input;
      const draftRow = await db.drafts.get(projectId);
      if (!draftRow) return { kind: "NO_PROJECT" };

      if (input.target.kind === "revision") {
        const target = await db.importedDocuments.get(input.target.importedDocumentId);
        if (!target || target.projectId !== projectId) return { kind: "NOT_FOUND" };
      }

      const duplicate = await db.documentRevisions.where("contentHash").equals(contentHash).filter((r) => r.projectId === projectId).first();
      if (duplicate) return { kind: "DUPLICATE", importedDocumentId: duplicate.importedDocumentId };

      const parsed = parseWeaveSpec(draftRow.specText);
      if (!parsed.document) return { kind: "INVALID_DRAFT", issues: parsed.issues };

      const importedDocumentId = input.target.kind === "new" ? newId() : input.target.importedDocumentId;
      const revisionId = input.revisionId ?? newId();
      const records = importRecords(
        input.document,
        { importedDocumentId, revisionId, newDocument: input.target.kind === "new" },
        now,
      );
      const next = addImportToDraft(parsed.document, records, input.entities ?? []);
      const gate = gateDocument(next);
      if (!gate.ok) return { kind: "INVALID", issues: gate.issues };

      if (records.importedDocument) await db.importedDocuments.add({ ...records.importedDocument, projectId });
      await db.documentRevisions.add({ ...records.revision, projectId, summaryJson, normalizedJson });
      await db.documentBlobs.add({ id: revisionId, projectId, bytes: input.bytes, byteSize: input.bytes.byteLength });
      await db.drafts.put({ projectId, specText: serializeWeaveSpec(gate.document), updatedAt: now });
      if (input.audit) await db.auditEvents.add({ id: newId(), projectId, timestamp: now, actor: input.audit.actor, actionCode: input.audit.actionCode, subjectId: revisionId });
      return { kind: "STORED", importedDocumentId, revisionId };
    }),
  );

  if (!outcome.ok) return { ok: false, reason: "STORAGE", message: STORAGE_MESSAGE, error: outcome.error };
  const result = outcome.value;
  switch (result.kind) {
    case "STORED":
      return { ok: true, importedDocumentId: result.importedDocumentId, revisionId: result.revisionId };
    case "DUPLICATE":
      return {
        ok: false,
        reason: "DOCUMENT_ALREADY_IMPORTED",
        code: "DOCUMENT_ALREADY_IMPORTED",
        importedDocumentId: result.importedDocumentId,
        message: "This exact file is already in the project. It was not stored again.",
      };
    case "NO_PROJECT":
    case "NOT_FOUND":
      return { ok: false, reason: "NOT_FOUND", message: "The project or the document was not found. Nothing was saved." };
    case "INVALID_DRAFT":
    case "INVALID":
      return {
        ok: false,
        reason: "VALIDATION",
        message: "The import would leave the project model invalid. Nothing was saved.",
        issues: result.issues,
      };
  }
}

/**
 * Replaces the stored extraction of one revision with an extraction of the same bytes, such as the same scan after
 * text recognition (Phase 08A). The original file, its hash, the revision id and the draft are unchanged; the new
 * extraction must name the same content hash. An audit event records it.
 */
export async function replaceExtraction(projectId: string, revisionId: string, document: FusionDocument, audit: { actor: string; actionCode: string }, now = new Date().toISOString()): Promise<{ ok: true } | { ok: false; reason: "NOT_FOUND" | "MISMATCH"; message: string } | { ok: false; reason: "STORAGE"; message: string; error: StorageError }> {
  const normalizedJson = JSON.stringify(document);
  const summaryJson = JSON.stringify(extractionSummary(document));
  const out = await withDb((db) =>
    db.transaction("rw", [db.documentRevisions, db.auditEvents], async (): Promise<"ok" | "missing" | "mismatch"> => {
      const row = await db.documentRevisions.get(revisionId);
      if (!row || row.projectId !== projectId) return "missing";
      if (row.contentHash !== document.contentHash) return "mismatch";
      await db.documentRevisions.put({ ...row, normalizedJson, summaryJson });
      await db.auditEvents.add({ id: newId(), projectId, timestamp: now, actor: audit.actor, actionCode: audit.actionCode, subjectId: revisionId });
      return "ok";
    }),
  );
  if (!out.ok) return { ok: false, reason: "STORAGE", message: STORAGE_MESSAGE, error: out.error };
  if (out.value === "missing") return { ok: false, reason: "NOT_FOUND", message: "The revision is not in this project. Nothing was saved." };
  if (out.value === "mismatch") return { ok: false, reason: "MISMATCH", message: "The recognized text belongs to a different file. Nothing was saved." };
  return { ok: true };
}

type CommitOutcome =
  | { kind: "STORED"; importedDocumentId: string; revisionId: string }
  | { kind: "DUPLICATE"; importedDocumentId: string }
  | { kind: "NO_PROJECT" }
  | { kind: "NOT_FOUND" }
  | { kind: "INVALID_DRAFT"; issues: ValidationIssue[] }
  | { kind: "INVALID"; issues: ValidationIssue[] };

/** Renames a document in the library and in the draft. The new name is checked like any other draft change. */
export async function renameDocument(projectId: string, importedDocumentId: string, fileName: string): Promise<MutationResult> {
  const name = fileName.trim();
  if (name.length === 0) return { ok: false, reason: "INVALID_NAME", message: "Enter a file name." };
  if (name.length > MAX_DOCUMENT_NAME) return { ok: false, reason: "INVALID_NAME", message: `Use at most ${MAX_DOCUMENT_NAME} characters.` };
  return mutateDraft(projectId, importedDocumentId, (db, draft) => {
    const doc = draft.importedDocuments.find((d) => d.id === importedDocumentId);
    if (!doc) return { kind: "NOT_FOUND" as const };
    return {
      kind: "OK" as const,
      draft: {
        ...draft,
        importedDocuments: draft.importedDocuments.map((d) => (d.id === importedDocumentId ? { ...d, fileName: name } : d)),
      },
      write: () => db.importedDocuments.update(importedDocumentId, { fileName: name }),
    };
  });
}

/**
 * Removes a document: its row, every revision, the stored bytes, and every source reference that points at
 * one of its revisions in the draft. Entities that were built from the document stay, without those references.
 */
export async function deleteDocument(projectId: string, importedDocumentId: string): Promise<MutationResult> {
  return mutateDraft(projectId, importedDocumentId, (db, draft) => {
    const doc = draft.importedDocuments.find((d) => d.id === importedDocumentId);
    if (!doc) return { kind: "NOT_FOUND" as const };
    const next = removeDocumentFromDraft(draft, importedDocumentId, revisionIdsOf(draft, importedDocumentId));
    return {
      kind: "OK" as const,
      draft: next,
      write: async () => {
        const revisions = await db.documentRevisions.where("importedDocumentId").equals(importedDocumentId).toArray();
        const ids = revisions.map((r) => r.id);
        await db.documentBlobs.bulkDelete(ids);
        await db.documentRevisions.bulkDelete(ids);
        await db.importedDocuments.delete(importedDocumentId);
      },
    };
  });
}

function revisionIdsOf(draft: WeaveSpecDocument, importedDocumentId: string): Set<string> {
  return new Set(draft.documentRevisions.filter((r) => r.importedDocumentId === importedDocumentId).map((r) => r.id));
}

/**
 * Pure: the draft without one document. Source references to its revisions are removed from every entity,
 * field, relationship and business rule that carries them. Nothing else is changed.
 */
export function removeDocumentFromDraft(draft: WeaveSpecDocument, importedDocumentId: string, revisionIds: Set<string>): WeaveSpecDocument {
  const keep = <T extends { documentRevisionId: string }>(refs: T[]) => refs.filter((r) => !revisionIds.has(r.documentRevisionId));
  return {
    ...draft,
    importedDocuments: draft.importedDocuments.filter((d) => d.id !== importedDocumentId),
    documentRevisions: draft.documentRevisions.filter((r) => r.importedDocumentId !== importedDocumentId),
    entities: draft.entities.map((e) => ({
      ...e,
      sourceReferences: keep(e.sourceReferences),
      fields: e.fields.map((f) => ({ ...f, sourceReferences: keep(f.sourceReferences) })),
    })),
    relationships: draft.relationships.map((r) => ({ ...r, sourceReferences: keep(r.sourceReferences) })),
    businessRules: draft.businessRules.map((b) => ({ ...b, sourceReferences: keep(b.sourceReferences) })),
  };
}

type DraftChange =
  | { kind: "NOT_FOUND" }
  | { kind: "OK"; draft: WeaveSpecDocument; write: () => Promise<unknown> };

/**
 * Shared shape of rename and delete: read the draft, compute the change, validate it, then write the
 * document rows and the draft in one transaction.
 */
async function mutateDraft(
  projectId: string,
  importedDocumentId: string,
  change: (db: SchemweaveDB, draft: WeaveSpecDocument) => DraftChange,
): Promise<MutationResult> {
  const outcome = await withDb((db) =>
    db.transaction("rw", [db.drafts, db.importedDocuments, db.documentRevisions, db.documentBlobs], async (): Promise<MutationOutcome> => {
      const row = await db.importedDocuments.get(importedDocumentId);
      const draftRow = await db.drafts.get(projectId);
      if (!row || row.projectId !== projectId || !draftRow) return { kind: "NOT_FOUND" };
      const parsed = parseWeaveSpec(draftRow.specText);
      if (!parsed.document) return { kind: "INVALID", issues: parsed.issues };
      const computed = change(db, parsed.document);
      if (computed.kind === "NOT_FOUND") return { kind: "NOT_FOUND" };
      const gate = gateDocument(computed.draft);
      if (!gate.ok) return { kind: "INVALID", issues: gate.issues };
      await computed.write();
      await db.drafts.put({ projectId, specText: serializeWeaveSpec(gate.document), updatedAt: new Date().toISOString() });
      return { kind: "OK" };
    }),
  );
  if (!outcome.ok) return { ok: false, reason: "STORAGE", message: STORAGE_MESSAGE, error: outcome.error };
  const result = outcome.value;
  if (result.kind === "OK") return { ok: true };
  if (result.kind === "NOT_FOUND") return { ok: false, reason: "NOT_FOUND", message: "The document was not found in this project. Nothing was changed." };
  return { ok: false, reason: "VALIDATION", message: "The change would leave the project model invalid. Nothing was changed.", issues: result.issues };
}

type MutationOutcome = { kind: "OK" } | { kind: "NOT_FOUND" } | { kind: "INVALID"; issues: ValidationIssue[] };
