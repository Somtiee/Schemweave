/**
 * One list of everything that happened to a project's configuration: the revisions of its documents, each saved change
 * to the draft (the audit events) and each published version, oldest first. Entries that share a timestamp are put in
 * the order a change happens in: a revision before the changes it causes, those before a version that carries them.
 * Audit events written in one moment keep the order they were recorded in: their identifiers are made in time order, and the store lists equal timestamps by identifier.
 */

export type TimelineKind = "revision" | "change" | "version";

export interface TimelineEntry {
  kind: TimelineKind;
  at: string;
  id: string;
  title: string;
  detail?: string;
}

export interface TimelineInput {
  revisions: ReadonlyArray<{ id: string; importedAt: string; fileName: string; number: number }>;
  changes: ReadonlyArray<{ id: string; timestamp: string; actionCode: string; subjectId: string; actor: string }>;
  versions: ReadonlyArray<{ id: string; versionNumber: number; createdAt: string; changeSummary: string }>;
}

const ORDER: Record<TimelineKind, number> = { revision: 0, change: 1, version: 2 };

export function buildTimeline(input: TimelineInput): TimelineEntry[] {
  const entries: Array<TimelineEntry & { seq: number }> = [];
  let seq = 0;
  for (const r of input.revisions) entries.push({ kind: "revision", at: r.importedAt, id: r.id, title: `Revision ${r.number} of ${r.fileName}`, seq: seq++ });
  for (const c of input.changes) entries.push({ kind: "change", at: c.timestamp, id: c.id, title: c.actionCode, detail: `${c.actor}, subject ${c.subjectId}`, seq: seq++ });
  for (const v of input.versions) entries.push({ kind: "version", at: v.createdAt, id: v.id, title: `Published version ${v.versionNumber}`, detail: v.changeSummary, seq: seq++ });
  return entries
    .sort((a, b) => a.at.localeCompare(b.at) || ORDER[a.kind] - ORDER[b.kind] || a.seq - b.seq)
    .map(({ seq: _seq, ...rest }) => {
      void _seq;
      return rest;
    });
}
