import { exportProject } from "../../core/port/export";
import { CODES } from "../../core/registry/codes";
import { sha256Hex } from "../../core/weavespec/hash";
import { newId } from "../../core/weavespec/ids";
import { parseWeaveSpec } from "../../core/weavespec/parse";
import type { WeaveSpecDocument } from "../../core/weavespec/schema";
import { withDb, type PublishedVersionRow } from "../db";
import type { Result, StorageError } from "../errors";
import { loadDraft } from "./drafts";

/**
 * WeaveDeploy storage. Published versions are immutable, so "which version is active" is kept apart from them, in the
 * settings table. Activating a version writes that setting and a VERSION_ACTIVATED audit event in one transaction.
 * Everything stays in this browser: nothing here publishes to a server.
 */

const activeKey = (projectId: string) => `deploy:${projectId}:active`;

export function getActiveVersionId(projectId: string): Promise<Result<string | null>> {
  return withDb(async (db) => (await db.settings.get(activeKey(projectId)))?.value ?? null);
}

export interface VersionEntry {
  row: PublishedVersionRow;
  active: boolean;
}

/** Published versions, newest first, with exactly one marked active when one is. */
export function listVersions(projectId: string): Promise<Result<VersionEntry[]>> {
  return withDb(async (db) => {
    const rows = (await db.publishedVersions.where("projectId").equals(projectId).sortBy("versionNumber")).reverse();
    const active = (await db.settings.get(activeKey(projectId)))?.value ?? null;
    return rows.map((row) => ({ row, active: row.id === active }));
  });
}

export type ActivateOutcome = { ok: true; versionId: string; already: boolean } | { ok: false; reason: "NOT_FOUND" | "STORAGE"; message: string; error?: StorageError };

export async function activateVersion(
  projectId: string,
  versionId: string,
  options: { actor?: string; now?: string; hooks?: { afterSettingWritten?: () => void | Promise<void> } } = {},
): Promise<ActivateOutcome> {
  const now = options.now ?? new Date().toISOString();
  const out = await withDb((db) =>
    db.transaction("rw", [db.settings, db.auditEvents, db.publishedVersions], async (): Promise<{ kind: "missing" } | { kind: "ok"; already: boolean }> => {
      const row = await db.publishedVersions.get(versionId);
      if (!row || row.projectId !== projectId) return { kind: "missing" };
      const current = (await db.settings.get(activeKey(projectId)))?.value ?? null;
      if (current === versionId) return { kind: "ok", already: true };
      await db.settings.put({ key: activeKey(projectId), value: versionId });
      await options.hooks?.afterSettingWritten?.();
      await db.auditEvents.add({ id: newId(), projectId, timestamp: now, actor: options.actor ?? "user", actionCode: CODES.VERSION_ACTIVATED, subjectId: versionId });
      return { kind: "ok", already: false };
    }),
  );
  if (!out.ok) return { ok: false, reason: "STORAGE", message: "The version was not activated. The previous active version is unchanged.", error: out.error };
  if (out.value.kind === "missing") return { ok: false, reason: "NOT_FOUND", message: "That version does not exist. The active version is unchanged." };
  return { ok: true, versionId, already: out.value.already };
}

export type RuntimeSelector = { kind: "active" } | { kind: "draft" } | { kind: "version"; number: number };

export interface RuntimeSource {
  mode: "published" | "draft";
  doc: WeaveSpecDocument;
  versionId: string | null;
  versionNumber: number | null;
  /** True when a published version exists but the draft is being run, so the page can say so. */
  hasPublished: boolean;
  activeVersionId: string | null;
}

export type SourceOutcome = { ok: true; source: RuntimeSource } | { ok: false; message: string; error?: StorageError };

/**
 * Chooses the configuration a generated application runs. By default the active published version; the draft only
 * when asked for or when nothing was ever published. A stored version is checked against its content hash first.
 */
export async function loadRuntimeSource(projectId: string, selector: RuntimeSelector): Promise<SourceOutcome> {
  const versions = await listVersions(projectId);
  if (!versions.ok) return { ok: false, message: "Published versions could not be read.", error: versions.error };
  const active = versions.value.find((v) => v.active)?.row.id ?? null;
  const hasPublished = versions.value.length > 0;
  const draftSource = async (): Promise<SourceOutcome> => {
    const draft = await loadDraft(projectId);
    if (!draft.ok) return { ok: false, message: "The draft could not be read.", error: draft.error };
    if (!draft.value?.document) return { ok: false, message: "The draft has errors, so no application can be generated from it. Fix them in the builder." };
    return { ok: true, source: { mode: "draft", doc: draft.value.document, versionId: null, versionNumber: null, hasPublished, activeVersionId: active } };
  };
  if (selector.kind === "draft") return draftSource();
  const chosen = selector.kind === "version" ? versions.value.find((v) => v.row.versionNumber === selector.number) : versions.value.find((v) => v.active);
  if (!chosen) {
    if (selector.kind === "version") return { ok: false, message: `Version ${selector.number} does not exist in this browser.` };
    // Nothing is active. Fall back to the newest published version, else to the draft.
    const newest = versions.value[0];
    if (!newest) return draftSource();
    return loadVersion(newest.row, hasPublished, active);
  }
  return loadVersion(chosen.row, hasPublished, active);
}

async function loadVersion(row: PublishedVersionRow, hasPublished: boolean, active: string | null): Promise<SourceOutcome> {
  if ((await sha256Hex(row.specText)) !== row.contentHash) return { ok: false, message: `Version ${row.versionNumber} does not match its content hash, so it is not run.` };
  const parsed = parseWeaveSpec(row.specText);
  if (!parsed.document) return { ok: false, message: `Version ${row.versionNumber} could not be read.` };
  return { ok: true, source: { mode: "published", doc: parsed.document, versionId: row.id, versionNumber: row.versionNumber, hasPublished, activeVersionId: active } };
}

/** A portable WeavePort package of one published version. The records of the project are not part of it. */
export async function exportVersionPackage(row: PublishedVersionRow): Promise<{ ok: true; text: string; fileName: string } | { ok: false; message: string }> {
  const parsed = parseWeaveSpec(row.specText);
  if (!parsed.document) return { ok: false, message: "The version could not be read." };
  const out = await exportProject(parsed.document);
  if (!out.ok) return { ok: false, message: out.issues[0]?.message ?? "The version could not be exported." };
  return { ok: true, text: out.text, fileName: `application-v${row.versionNumber}.schemweave.json` };
}
