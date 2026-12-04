import { CODES } from "../../core/registry/codes";
import { parseWeaveSpec } from "../../core/weavespec/parse";
import { WeaveSpecDocumentSchema, type WeaveSpecDocument } from "../../core/weavespec/schema";
import { serializeWeaveSpec } from "../../core/weavespec/serialize";
import { validate, type ValidationIssue } from "../../core/weavespec/validate";
import { withDb } from "../db";
import type { Result, StorageError } from "../errors";

export type DraftSaveResult =
  | { ok: true }
  | { ok: false; issues: ValidationIssue[]; error?: undefined }
  | { ok: false; error: StorageError; issues?: undefined };

/** Schema parse followed by referential validation. Returns the parsed document or the error issues. */
export function gateDocument(doc: unknown): { ok: true; document: WeaveSpecDocument } | { ok: false; issues: ValidationIssue[] } {
  const schema = WeaveSpecDocumentSchema.safeParse(doc);
  if (!schema.success) {
    return {
      ok: false,
      issues: schema.error.issues.map((i) => ({
        code: CODES.SCHEMA_VIOLATION,
        severity: "error" as const,
        path: i.path.length === 0 ? "$" : i.path.map(String).join("."),
        message: i.message,
      })),
    };
  }
  const result = validate(schema.data);
  if (!result.valid) return { ok: false, issues: result.issues };
  return { ok: true, document: schema.data };
}

/**
 * Saves the one Draft_Configuration of a project. Rejects (without opening a transaction)
 * when the validator reports any error, leaving the stored draft untouched.
 */
export async function saveDraft(projectId: string, doc: WeaveSpecDocument): Promise<DraftSaveResult> {
  const gate = gateDocument(doc);
  if (!gate.ok) return { ok: false, issues: gate.issues };
  const specText = serializeWeaveSpec(gate.document);
  const written = await withDb(async (db) => {
    await db.transaction("rw", db.drafts, async () => {
      await db.drafts.put({ projectId, specText, updatedAt: new Date().toISOString() });
    });
  });
  return written.ok ? { ok: true } : { ok: false, error: written.error };
}

export interface LoadedDraft {
  specText: string;
  document: WeaveSpecDocument | null;
  issues: ValidationIssue[];
}

/** Loads the stored canonical text and re-parses it through the full load pipeline. */
export function loadDraft(projectId: string): Promise<Result<LoadedDraft | null>> {
  return withDb(async (db) => {
    const row = await db.drafts.get(projectId);
    if (!row) return null;
    const parsed = parseWeaveSpec(row.specText);
    return { specText: row.specText, document: parsed.document, issues: parsed.issues };
  });
}

/** The exact stored text, without re-parsing. */
export function loadDraftText(projectId: string): Promise<Result<string | null>> {
  return withDb(async (db) => (await db.drafts.get(projectId))?.specText ?? null);
}
