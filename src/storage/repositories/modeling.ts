import type { FusionDocument } from "../../core/fusion/types";
import { newId } from "../../core/weavespec/ids";
import { parseWeaveSpec } from "../../core/weavespec/parse";
import type { WeaveSpecDocument } from "../../core/weavespec/schema";
import { serializeWeaveSpec } from "../../core/weavespec/serialize";
import type { ValidationIssue } from "../../core/weavespec/validate";
import { withDb, type AuditEventRow } from "../db";
import type { Result, StorageError } from "../errors";
import { gateDocument } from "./drafts";

/**
 * Persistence for WeaveSchema, the rule review and WeaveTrace. Every change to the draft goes through
 * `changeDraft`: load, apply a pure change, validate the whole result, then write the draft (and an audit event when
 * the change has one) in a single transaction. A refusal or a failure leaves the stored draft exactly as it was.
 */

export interface DraftChange {
  ok: true;
  doc: WeaveSpecDocument;
  audit?: { actionCode: string; subjectId: string } | null;
  /** Anything the caller wants back, such as the number of rules added. */
  info?: Record<string, unknown>;
}
export interface DraftRefusal {
  ok: false;
  issues: Array<{ code: string; message: string; path?: string }>;
}

export type ChangeOutcome =
  | { ok: true; doc: WeaveSpecDocument; info: Record<string, unknown> }
  | { ok: false; reason: "NOT_FOUND"; message: string }
  | { ok: false; reason: "REFUSED"; message: string; issues: Array<{ code: string; message: string; path?: string }> }
  | { ok: false; reason: "VALIDATION"; message: string; issues: ValidationIssue[] }
  | { ok: false; reason: "STORAGE"; message: string; error: StorageError };

export interface ChangeHooks {
  /** Test seam: runs inside the transaction after the draft is written and before the audit event. May throw. */
  afterDraftWritten?: () => void | Promise<void>;
}

const SAVE_FAILED = "The change was not saved. Previously stored data is unchanged.";

type Inside =
  | { kind: "ok"; doc: WeaveSpecDocument; info: Record<string, unknown> }
  | { kind: "none" }
  | { kind: "refused"; issues: DraftRefusal["issues"] }
  | { kind: "invalid"; issues: ValidationIssue[] };

export async function changeDraft(
  projectId: string,
  change: (doc: WeaveSpecDocument) => DraftChange | DraftRefusal,
  options: { actor?: string; now?: string; hooks?: ChangeHooks } = {},
): Promise<ChangeOutcome> {
  const now = options.now ?? new Date().toISOString();
  const written = await withDb((db) =>
    db.transaction("rw", db.drafts, db.auditEvents, async (): Promise<Inside> => {
      const row = await db.drafts.get(projectId);
      if (!row) return { kind: "none" };
      const parsed = parseWeaveSpec(row.specText);
      if (!parsed.document) return { kind: "invalid", issues: parsed.issues };
      const result = change(parsed.document);
      if (!result.ok) return { kind: "refused", issues: result.issues };
      const gate = gateDocument(result.doc);
      if (!gate.ok) return { kind: "invalid", issues: gate.issues };
      await db.drafts.put({ projectId, specText: serializeWeaveSpec(gate.document), updatedAt: now });
      await options.hooks?.afterDraftWritten?.();
      if (result.audit) {
        const event: AuditEventRow = {
          id: newId(),
          projectId,
          timestamp: now,
          actor: options.actor ?? "user",
          actionCode: result.audit.actionCode,
          subjectId: result.audit.subjectId,
        };
        await db.auditEvents.add(event);
      }
      return { kind: "ok", doc: gate.document, info: result.info ?? {} };
    }),
  );
  if (!written.ok) return { ok: false, reason: "STORAGE", message: SAVE_FAILED, error: written.error };
  const r = written.value;
  if (r.kind === "ok") return { ok: true, doc: r.doc, info: r.info };
  if (r.kind === "none") return { ok: false, reason: "NOT_FOUND", message: "The project was not found. Nothing was changed." };
  if (r.kind === "refused") return { ok: false, reason: "REFUSED", message: r.issues[0]?.message ?? "The change was refused.", issues: r.issues };
  return { ok: false, reason: "VALIDATION", message: "The change would leave the project model invalid. Nothing was changed.", issues: r.issues };
}

// ---------- stored extractions ----------

export interface RevisionSource {
  revisionId: string;
  importedDocumentId: string;
  fileName: string;
  fileType: string;
  /** True for the newest revision of its document. Inference reads only these. */
  latest: boolean;
  /** The stored extraction, or null when it is not stored or cannot be read. */
  document: FusionDocument | null;
}

/** Every stored revision of the project's documents with its normalized content. */
export function listRevisionSources(projectId: string): Promise<Result<RevisionSource[]>> {
  return withDb(async (db) => {
    const docs = await db.importedDocuments.where("projectId").equals(projectId).toArray();
    const revisions = await db.documentRevisions.where("projectId").equals(projectId).toArray();
    const out: RevisionSource[] = [];
    for (const doc of docs) {
      const mine = revisions.filter((r) => r.importedDocumentId === doc.id).sort((a, b) => a.importedAt.localeCompare(b.importedAt) || a.id.localeCompare(b.id));
      mine.forEach((rev, i) => {
        let document: FusionDocument | null = null;
        if (rev.normalizedJson) {
          try {
            document = JSON.parse(rev.normalizedJson) as FusionDocument;
          } catch {
            document = null;
          }
        }
        out.push({ revisionId: rev.id, importedDocumentId: doc.id, fileName: doc.fileName, fileType: doc.fileType, latest: i === mine.length - 1, document });
      });
    }
    return out.sort((a, b) => a.fileName.localeCompare(b.fileName) || a.revisionId.localeCompare(b.revisionId));
  });
}

// ---------- decisions and layout (settings table, no schema change) ----------

const MAX_KEYS = 2000;
export type DecisionKind = "rejectedProposals" | "dismissedQueue";
const decisionKey = (projectId: string, kind: DecisionKind) => `modeling:${projectId}:${kind}`;
const layoutKey = (projectId: string) => `modeling:${projectId}:layout`;

export function loadDecisions(projectId: string, kind: DecisionKind): Promise<Result<string[]>> {
  return withDb(async (db) => {
    const row = await db.settings.get(decisionKey(projectId, kind));
    if (!row) return [];
    try {
      const value: unknown = JSON.parse(row.value);
      return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string").slice(0, MAX_KEYS) : [];
    } catch {
      return [];
    }
  });
}

/** Adds or removes one key. A rejected proposal or a dismissed queue item stays that way across sessions. */
export function setDecision(projectId: string, kind: DecisionKind, key: string, present: boolean): Promise<Result<string[]>> {
  return withDb((db) =>
    db.transaction("rw", db.settings, async () => {
      const row = await db.settings.get(decisionKey(projectId, kind));
      let list: string[] = [];
      try {
        const value: unknown = row ? JSON.parse(row.value) : [];
        if (Array.isArray(value)) list = value.filter((v): v is string => typeof v === "string");
      } catch {
        list = [];
      }
      const next = present ? [...new Set([...list, key])].slice(-MAX_KEYS) : list.filter((k) => k !== key);
      await db.settings.put({ key: decisionKey(projectId, kind), value: JSON.stringify(next) });
      return next;
    }),
  );
}

export type Layout = Record<string, { x: number; y: number }>;

export function loadLayout(projectId: string): Promise<Result<Layout>> {
  return withDb(async (db) => {
    const row = await db.settings.get(layoutKey(projectId));
    if (!row) return {};
    try {
      const value: unknown = JSON.parse(row.value);
      if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
      const out: Layout = {};
      for (const [id, pos] of Object.entries(value as Record<string, unknown>)) {
        const p = pos as { x?: unknown; y?: unknown };
        if (typeof p?.x === "number" && typeof p?.y === "number" && Number.isFinite(p.x) && Number.isFinite(p.y)) out[id] = { x: p.x, y: p.y };
      }
      return out;
    } catch {
      return {};
    }
  });
}

export function saveLayout(projectId: string, layout: Layout): Promise<Result<void>> {
  return withDb(async (db) => {
    await db.settings.put({ key: layoutKey(projectId), value: JSON.stringify(layout) });
  });
}
