import { exportBundle, type BundleExport, type BundleImport, type BundleRecord, type BundleSource } from "../../core/port/bundle";
import { logRevisions } from "./recordHistory";
import { remapSourceIds } from "../../core/port/remap";
import type { FusionDocument } from "../../core/fusion/types";
import { extractionSummary } from "../../core/fusion";
import { CODES } from "../../core/registry/codes";
import { sha256Hex } from "../../core/weavespec/hash";
import { newId } from "../../core/weavespec/ids";
import { parseWeaveSpec } from "../../core/weavespec/parse";
import { serializeWeaveSpec } from "../../core/weavespec/serialize";
import type { ValidationIssue } from "../../core/weavespec/validate";
import { withDb, type ProjectRow } from "../db";
import type { StorageError } from "../errors";
import { gateDocument } from "./drafts";
import { ensureDefaultWorkspace } from "./workspaces";

/** Storage side of WeavePort bundles: reading what to export, and writing an imported bundle as a new project. */

export interface BundleSelection {
  /** `draft`, or the id of a published version. */
  source: "draft" | { versionId: string };
  recordEntityIds: string[];
  includeSourceDocuments: boolean;
  confirmSensitive: boolean;
  now?: string;
}

export type ProjectBundleOutcome = BundleExport | { ok: false; issues: ValidationIssue[]; error?: StorageError };

export async function exportProjectBundle(projectId: string, selection: BundleSelection): Promise<ProjectBundleOutcome> {
  const now = selection.now ?? new Date().toISOString();
  const read = await withDb(async (db) => {
    const draft = await db.drafts.get(projectId);
    const versions = await db.publishedVersions.where("projectId").equals(projectId).sortBy("versionNumber");
    return { draft: draft ?? null, versions };
  });
  if (!read.ok) return { ok: false, error: read.error, issues: [{ code: CODES.STORAGE_WRITE_FAILED, severity: "error", path: "$", message: "The project could not be read." }] };
  let specText = read.value.draft?.specText ?? null;
  if (selection.source !== "draft") {
    const id = selection.source.versionId;
    const row = read.value.versions.find((v) => v.id === id);
    if (!row) return { ok: false, issues: [{ code: CODES.VERSION_NOT_FOUND, severity: "error", path: "$", message: "That version does not exist." }] };
    if ((await sha256Hex(row.specText)) !== row.contentHash) return { ok: false, issues: [{ code: CODES.VERSION_HASH_MISMATCH, severity: "error", path: "$", message: `Version ${row.versionNumber} does not match its content hash, so it is not exported.` }] };
    specText = row.specText;
  }
  if (!specText) return { ok: false, issues: [{ code: CODES.SCHEMA_VIOLATION, severity: "error", path: "$", message: "The project has no draft to export." }] };
  const parsed = parseWeaveSpec(specText);
  if (!parsed.document) return { ok: false, issues: parsed.issues };
  const doc = parsed.document;

  const wantRecords = selection.recordEntityIds.length > 0;
  const data = await withDb(async (db) => {
    const rows = wantRecords ? (await db.operationalRecords.where("projectId").equals(projectId).toArray()).filter((r) => selection.recordEntityIds.includes(r.entityId)) : [];
    const sources: BundleSource[] = [];
    if (selection.includeSourceDocuments) {
      for (const rev of doc.documentRevisions) {
        const blob = await db.documentBlobs.get(rev.id);
        const meta = doc.importedDocuments.find((d) => d.id === rev.importedDocumentId);
        if (blob && meta && blob.projectId === projectId) sources.push({ revisionId: rev.id, importedDocumentId: meta.id, fileName: meta.fileName, fileType: meta.fileType, bytes: blob.bytes });
      }
    }
    return { rows, sources };
  });
  if (!data.ok) return { ok: false, error: data.error, issues: [{ code: CODES.STORAGE_WRITE_FAILED, severity: "error", path: "$", message: "The records could not be read." }] };
  const records: BundleRecord[] = data.value.rows.map((r) => ({ id: r.id, entityId: r.entityId, fields: r.fields as BundleRecord["fields"], createdAt: r.createdAt, ...(r.updatedAt ? { updatedAt: r.updatedAt } : {}) }));
  const out = await exportBundle(
    { doc, records, sources: data.value.sources, versions: read.value.versions.map((v) => ({ versionNumber: v.versionNumber, contentHash: v.contentHash, changeSummary: v.changeSummary, createdAt: v.createdAt })) },
    { recordEntityIds: selection.recordEntityIds, includeSourceDocuments: selection.includeSourceDocuments, confirmSensitive: selection.confirmSensitive, createdAt: now },
  );
  if (out.ok) await withDb(async (db) => void (await db.auditEvents.add({ id: newId(), projectId, timestamp: now, actor: "user", actionCode: CODES.BUNDLE_EXPORTED, subjectId: projectId })));
  return out;
}

export interface ParsedSource {
  revisionId: string;
  document: FusionDocument;
}

export type BundleProjectOutcome =
  | { ok: true; project: ProjectRow; records: number; sources: number }
  | { ok: false; issues: ValidationIssue[]; error?: StorageError };

/**
 * Creates a new project from a bundle that was read and checked by `importBundle`. Records get new identifiers, and
 * restored documents get identifiers of their own, so nothing of the project the bundle came from is overwritten.
 * The project, its draft, its records and its documents are written in one transaction.
 */
export async function importBundleAsProject(result: Extract<BundleImport, { ok: true }>, parsed: readonly ParsedSource[], options: { now?: string; workspaceId?: string } = {}): Promise<BundleProjectOutcome> {
  const now = options.now ?? new Date().toISOString();
  const workspace = options.workspaceId ? { ok: true as const, value: { id: options.workspaceId } } : await ensureDefaultWorkspace();
  if (!workspace.ok) return { ok: false, error: workspace.error, issues: [{ code: CODES.STORAGE_ACCESS_DENIED, severity: "error", path: "$", message: workspace.error.message }] };
  const projectId = newId();
  const restoring = result.sources.length > 0;
  const remapped = restoring ? remapSourceIds(result.document, projectId) : null;
  const doc = remapped ? remapped.doc : result.document;
  const gate = gateDocument(doc);
  if (!gate.ok) return { ok: false, issues: gate.issues };
  const project: ProjectRow = { id: projectId, workspaceId: workspace.value.id, name: (gate.document.workspaceMeta.name || "Imported project").slice(0, 64), createdAt: now };
  const specText = serializeWeaveSpec(gate.document);
  const written = await withDb((db) =>
    db.transaction("rw", [db.projects, db.drafts, db.operationalRecords, db.recordRevisions, db.importedDocuments, db.documentRevisions, db.documentBlobs, db.auditEvents], async () => {
      await db.projects.add(project);
      await db.drafts.add({ projectId, specText, updatedAt: now });
      if (result.records.length > 0) {
        const rows = result.records.map((r) => ({ id: newId(), projectId, entityId: r.entityId, fields: r.fields, createdAt: r.createdAt, ...(r.updatedAt ? { updatedAt: r.updatedAt } : {}) }));
        await db.operationalRecords.bulkAdd(rows);
        await logRevisions(db, rows.map((r) => ({ projectId, recordId: r.id, entityId: r.entityId, at: now, actor: "import", change: "imported" as const, before: null, after: r.fields })));
      }
      if (remapped) {
        const done = new Set<string>();
        for (const s of result.sources) {
          const revisionId = remapped.revisions.get(s.revisionId) as string;
          const documentId = remapped.documents.get(s.importedDocumentId) as string;
          const source = parsed.find((p) => p.revisionId === s.revisionId);
          const meta = gate.document.importedDocuments.find((d) => d.id === documentId);
          const rev = gate.document.documentRevisions.find((r) => r.id === revisionId);
          if (!source || !meta || !rev) continue;
          if (!done.has(documentId) && !(await db.importedDocuments.get(documentId))) await db.importedDocuments.add({ ...meta, projectId });
          done.add(documentId);
          await db.documentRevisions.add({ ...rev, projectId, summaryJson: JSON.stringify(extractionSummary(source.document)), normalizedJson: JSON.stringify(source.document) });
          await db.documentBlobs.add({ id: revisionId, projectId, bytes: s.bytes, byteSize: s.bytes.byteLength });
        }
      }
      await db.auditEvents.add({ id: newId(), projectId, timestamp: now, actor: "user", actionCode: CODES.BUNDLE_IMPORTED, subjectId: projectId });
    }),
  );
  if (!written.ok) return { ok: false, error: written.error, issues: [{ code: CODES.STORAGE_WRITE_FAILED, severity: "error", path: "$", message: "The bundle was not imported. Nothing was written." }] };
  return { ok: true, project, records: result.records.length, sources: result.sources.length };
}
