"use client";
import { History } from "lucide-react";
import { EmptyState } from "@/components/shared/EmptyState";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { buildTimeline } from "@/core/sync/timeline";
import type { SyncState } from "./useSync";

const LABEL = { revision: "Document revision", change: "Saved change", version: "Published version" } as const;
const TONE = { revision: "info", change: "neutral", version: "success" } as const;

/** Document revisions, saved changes to the draft and published versions in one list, oldest first (Requirement 20.4). */
export function Timeline({ s }: { s: SyncState }) {
  const entries = buildTimeline({
    revisions: s.docs.flatMap((d) => d.revisions.map((r, i) => ({ id: r.id, importedAt: r.importedAt, fileName: d.fileName, number: i + 1 }))),
    changes: s.audit,
    versions: s.versions.map((v) => ({ id: v.row.id, versionNumber: v.row.versionNumber, createdAt: v.row.createdAt, changeSummary: v.row.changeSummary })),
  });
  if (entries.length === 0) {
    return (
      <EmptyState title="Nothing has happened yet" icon={<History className="h-8 w-8 text-muted" aria-hidden="true" />}>
        <p>No document revision, saved change or published version exists in this project. Import a document, change the model or publish a version and it appears here.</p>
      </EmptyState>
    );
  }
  return (
    <section aria-labelledby="tl-heading" className="space-y-3" data-testid="timeline">
      <h3 id="tl-heading" className="text-base font-semibold">History of the configuration, oldest first</h3>
      <p className="text-xs text-muted">Entries that share a moment are ordered revision, change, version, and changes written in one moment keep the order they were recorded in.</p>
      <ol className="space-y-2" aria-label="History entries">
        {entries.map((e, i) => (
          <li key={`${e.kind}-${e.id}-${i}`} className="grid gap-1 rounded-md border border-border bg-surface p-3 text-sm sm:grid-cols-[11rem,9rem,1fr]" data-testid="timeline-entry" data-kind={e.kind}>
            <span className="font-mono text-xs text-muted">{e.at.slice(0, 19).replace("T", " ")} UTC</span>
            <span><Badge tone={TONE[e.kind]}>{LABEL[e.kind]}</Badge></span>
            <span className="min-w-0">
              <span className="font-medium"><UntrustedText value={e.title} /></span>
              {e.detail ? <span className="block text-xs text-muted"><UntrustedText value={e.detail} /></span> : null}
              <span className="block break-all font-mono text-xs text-muted">{e.id}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}