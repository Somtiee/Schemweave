import Dexie from "dexie";
import { newId } from "../../core/weavespec/ids";
import { sha256Hex } from "../../core/weavespec/hash";
import { serializeWeaveSpec } from "../../core/weavespec/serialize";
import type { WeaveSpecDocument } from "../../core/weavespec/schema";
import type { ValidationIssue } from "../../core/weavespec/validate";
import { withDb, type PublishedVersionRow } from "../db";
import type { Result, StorageError } from "../errors";
import { gateDocument } from "./drafts";

export type CreatePublishedVersionResult =
  | { ok: true; version: PublishedVersionRow; error?: undefined }
  | { ok: false; error: StorageError; issues?: undefined }
  | { ok: false; issues: ValidationIssue[]; error?: undefined };

/**
 * Creates the next Published_Version for a project. This module exports no update or delete.
 *
 * The canonical JSON and its SHA-256 are computed immediately before the transaction opens:
 * WebCrypto's digest is a foreign async operation, and awaiting it inside an IndexedDB
 * transaction would let the transaction auto-commit. The transaction itself reads the highest
 * version number and inserts the next one atomically, and persists nothing on failure.
 */
export interface PublishOptions {
  /** Phase 05: an audit event written in the same transaction as the version, so both exist or neither does. */
  audit?: { actor: string; actionCode: string };
  now?: string;
  hooks?: { afterVersionWritten?: () => void | Promise<void> };
}

export async function createPublishedVersion(
  projectId: string,
  doc: WeaveSpecDocument,
  changeSummary: string,
  options: PublishOptions = {},
): Promise<CreatePublishedVersionResult> {
  const gate = gateDocument(doc);
  if (!gate.ok) return { ok: false, issues: gate.issues };
  const specText = serializeWeaveSpec(gate.document);
  const contentHash = await sha256Hex(specText);
  const now = options.now ?? new Date().toISOString();
  const created = await withDb((db) =>
    db.transaction("rw", db.publishedVersions, db.auditEvents, async () => {
      const last = await db.publishedVersions
        .where("[projectId+versionNumber]")
        .between([projectId, Dexie.minKey], [projectId, Dexie.maxKey])
        .last();
      const row: PublishedVersionRow = {
        id: newId(),
        projectId,
        versionNumber: (last?.versionNumber ?? 0) + 1,
        specText,
        contentHash,
        changeSummary,
        createdAt: now,
        active: false,
      };
      await db.publishedVersions.add(row);
      await options.hooks?.afterVersionWritten?.();
      if (options.audit) await db.auditEvents.add({ id: newId(), projectId, timestamp: now, actor: options.audit.actor, actionCode: options.audit.actionCode, subjectId: row.id });
      return row;
    }),
  );
  return created.ok ? { ok: true, version: created.value } : { ok: false, error: created.error };
}

export function getPublishedVersion(id: string): Promise<Result<PublishedVersionRow | null>> {
  return withDb(async (db) => (await db.publishedVersions.get(id)) ?? null);
}

export function listPublishedVersions(projectId: string): Promise<Result<PublishedVersionRow[]>> {
  return withDb((db) => db.publishedVersions.where("projectId").equals(projectId).sortBy("versionNumber"));
}
