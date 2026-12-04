import type { FusionDocument } from "../fusion/types";
import { CODES } from "../registry/codes";
import type { ValidationIssue } from "../weavespec/validate";
import { unitsOf } from "./docdiff";
import { similarity, tokens } from "./textdiff";

/**
 * Decides whether an uploaded file is a revision of a document already in the project (WeaveSync). The decision is
 * advisory: a high-confidence match is proposed, an uncertain one is shown with its reasons, and the person can always
 * pick the document by hand or store the file as a new one. Nothing here reads storage.
 */

export interface StoredDocument {
  importedDocumentId: string;
  fileName: string;
  fileType: string;
  revisions: Array<{ id: string; contentHash: string; structureFingerprint: string | null }>;
  /** The latest revision's extraction, or null when it is not stored. */
  latest: FusionDocument | null;
}

export interface MatchCandidate {
  importedDocumentId: string;
  fileName: string;
  score: number;
  reasons: string[];
}

export type MatchResult =
  | { kind: "duplicate"; importedDocumentId: string; revisionId: string; fileName: string; issue: ValidationIssue }
  | { kind: "match"; confidence: "high"; target: MatchCandidate; candidates: MatchCandidate[] }
  | { kind: "uncertain"; candidates: MatchCandidate[] }
  | { kind: "new"; candidates: MatchCandidate[] };

/** A file name without its extension and without version marks, so "policy-v2.md" and "Policy.md" compare equal. */
export function baseName(fileName: string): string {
  return fileName
    .replace(/\.[A-Za-z0-9]{1,8}$/, "")
    .toLowerCase()
    .replace(/[_.-]+/g, " ")
    .replace(/(?<![\p{L}])(?:v|ver|version|rev|revision)\s*\d+(?:\s\d+)*(?![\p{L}])/gu, " ")
    .replace(/\(\d+\)/g, " ")
    .replace(/(?<![\p{L}])(?:final|draft|copy|new|updated|revised|old)(?![\p{L}])/gu, " ")
    .replace(/(?<![\p{N}])\d{4}\s?\d{2}\s?\d{2}(?![\p{N}])/gu, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const HIGH = 0.72;
const POSSIBLE = 0.4;
const GAP = 0.15;

export function matchRevision(upload: FusionDocument, stored: StoredDocument[]): MatchResult {
  for (const s of stored) {
    const same = s.revisions.find((r) => r.contentHash === upload.contentHash);
    if (same) {
      const issue: ValidationIssue = { code: CODES.REVISION_UNCHANGED, severity: "info", path: s.fileName, message: `the file has the same content as a revision of ${s.fileName} that is already stored, so no revision is created and no change is proposed` };
      return { kind: "duplicate", importedDocumentId: s.importedDocumentId, revisionId: same.id, fileName: s.fileName, issue };
    }
  }
  const uploadText = unitsOf(upload).map((u) => u.text).join(" ");
  const candidates: MatchCandidate[] = stored.map((s) => {
    const reasons: string[] = [];
    const a = baseName(upload.fileName);
    const b = baseName(s.fileName);
    let name = 0;
    if (a !== "" && a === b) {
      name = 1;
      reasons.push("same file name apart from version marks");
    } else {
      name = a === "" || b === "" ? 0 : similarity(a, b);
      if (name >= 0.5) reasons.push("similar file name");
    }
    const type = s.fileType === upload.fileType ? 1 : 0;
    if (type === 1) reasons.push(`both are ${upload.fileType} files`);
    const structure = s.revisions.some((r) => r.structureFingerprint === upload.structureFingerprint) ? 1 : 0;
    if (structure === 1) reasons.push("same structure (block kinds and table headers)");
    let content = 0;
    if (s.latest) {
      const old = unitsOf(s.latest).map((u) => u.text).join(" ");
      content = tokens(old).length === 0 && tokens(uploadText).length === 0 ? 0 : similarity(old, uploadText);
      if (content >= 0.5) reasons.push(`${Math.round(content * 100)}% of the words are shared with the latest revision`);
    }
    const score = Math.round((name * 0.4 + content * 0.35 + structure * 0.15 + type * 0.1) * 1000) / 1000;
    return { importedDocumentId: s.importedDocumentId, fileName: s.fileName, score, reasons };
  });
  candidates.sort((x, y) => y.score - x.score || x.fileName.localeCompare(y.fileName) || x.importedDocumentId.localeCompare(y.importedDocumentId));
  const best = candidates[0];
  const second = candidates[1];
  if (best && best.score >= HIGH && (!second || best.score - second.score >= GAP)) return { kind: "match", confidence: "high", target: best, candidates };
  if (best && best.score >= POSSIBLE) return { kind: "uncertain", candidates };
  return { kind: "new", candidates };
}
