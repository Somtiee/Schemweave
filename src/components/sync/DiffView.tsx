"use client";
import { useState } from "react";
import { UntrustedText } from "@/components/shared/UntrustedText";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { DocumentDiff, TableChange, UnitChange } from "@/core/sync/docdiff";
import type { SpecChange } from "@/core/sync/specDiff";
import type { Segment } from "@/core/sync/textdiff";

/** Words that stay, go and arrive, marked by more than color: struck-through text, an underline and a hidden label. */
export function Segments({ segments, side }: { segments: Segment[]; side: "old" | "new" }) {
  return (
    <p className="whitespace-pre-wrap break-words text-sm leading-6">
      {segments.map((s, i) => {
        if (s.kind === "same") return <span key={i}><UntrustedText value={s.text} /></span>;
        if (s.kind === "removed") {
          return side === "old" ? (
            <del key={i} className="rounded-sm bg-surface-2 px-0.5 font-semibold text-danger decoration-2" data-testid="seg-removed">
              <span className="sr-only">removed: </span>
              <UntrustedText value={s.text} />
            </del>
          ) : null;
        }
        return side === "new" ? (
          <ins key={i} className="rounded-sm bg-success-soft px-0.5 font-semibold text-success underline decoration-2 underline-offset-2" data-testid="seg-added">
            <span className="sr-only">added: </span>
            <UntrustedText value={s.text} />
          </ins>
        ) : null;
      })}
    </p>
  );
}

const LABEL: Record<UnitChange["status"], string> = { same: "Unchanged", added: "New", removed: "Gone", changed: "Changed" };

function Row({ u }: { u: UnitChange }) {
  const old = u.old;
  const next = u.new;
  return (
    <li className="grid gap-3 border-t border-border py-3 first:border-t-0 md:grid-cols-2" data-testid="diff-row" data-status={u.status}>
      <div className="min-w-0 space-y-1" aria-label={`Original, ${LABEL[u.status]}`}>
        {old ? (
          <>
            <p className="text-xs text-muted">{old.location}</p>
            {u.segments ? <Segments segments={u.segments} side="old" /> : <p className={`whitespace-pre-wrap break-words text-sm leading-6 ${u.status === "removed" ? "font-semibold text-danger line-through decoration-2" : ""}`}><UntrustedText value={old.text} /></p>}
          </>
        ) : (
          <p className="text-sm text-muted">(not in the original)</p>
        )}
      </div>
      <div className="min-w-0 space-y-1" aria-label={`Revised, ${LABEL[u.status]}`}>
        {next ? (
          <>
            <p className="text-xs text-muted">{next.location}</p>
            {u.segments ? <Segments segments={u.segments} side="new" /> : <p className={`whitespace-pre-wrap break-words text-sm leading-6 ${u.status === "added" ? "font-semibold text-success" : ""}`}><UntrustedText value={next.text} /></p>}
          </>
        ) : (
          <p className="text-sm text-muted">(not in the revision)</p>
        )}
      </div>
    </li>
  );
}

function Table({ t }: { t: TableChange }) {
  return (
    <li className="space-y-1 rounded-md border border-border p-3 text-sm" data-testid="table-change">
      <p className="font-medium">
        <UntrustedText value={t.title} /> <span className="text-xs font-normal text-muted">({t.status})</span>
      </p>
      {t.oldLocation || t.newLocation ? <p className="text-xs text-muted">{t.oldLocation ? `Original: ${t.oldLocation}` : ""}{t.oldLocation && t.newLocation ? "; " : ""}{t.newLocation ? `Revised: ${t.newLocation}` : ""}</p> : null}
      {t.columnsAdded.length > 0 ? <p>New columns: <UntrustedText value={t.columnsAdded.map((c) => `${c} (${t.columnRefs[c]?.newRef ?? ""})`).join(", ")} /></p> : null}
      {t.columnsRemoved.length > 0 ? <p>Columns gone: <UntrustedText value={t.columnsRemoved.map((c) => `${c} (${t.columnRefs[c]?.oldRef ?? ""})`).join(", ")} /></p> : null}
      {t.typeChanges.map((c) => <p key={c.column}>Type of {c.column}: {c.from} to {c.to}</p>)}
      {t.rowsAdded + t.rowsRemoved + t.rowsChanged > 0 ? <p>Rows: {t.rowsAdded} new, {t.rowsRemoved} gone, {t.rowsChanged} changed</p> : null}
      {t.cells.slice(0, 8).map((c, i) => (
        <p key={i} className="text-xs text-muted">
          {c.rowKey} / {c.column}: <UntrustedText value={c.from ?? "(empty)"} />{c.oldRef ? ` (${c.oldRef})` : ""} becomes <UntrustedText value={c.to ?? "(empty)"} />{c.newRef ? ` (${c.newRef})` : ""}
        </p>
      ))}
    </li>
  );
}

/** The statements and tables of two revisions side by side. Unchanged statements are folded away until asked for. */
export function DiffView({ diff, oldLabel, newLabel }: { diff: DocumentDiff; oldLabel: string; newLabel: string }) {
  const [showSame, setShowSame] = useState(false);
  const rows = diff.units.filter((u) => showSame || u.status !== "same");
  const tables = diff.tables.filter((t) => t.status !== "same");
  return (
    <section aria-labelledby="diff-heading" className="space-y-3" data-testid="diff-view">
      <div className="flex flex-wrap items-center gap-3">
        <h3 id="diff-heading" className="text-base font-semibold">Source statements</h3>
        <span className="text-xs text-muted" data-testid="diff-counts">
          {diff.counts.changed} changed, {diff.counts.added} new, {diff.counts.removed} gone, {diff.counts.same} unchanged
          {diff.approximate ? " (approximate: the documents are very large)" : ""}
        </span>
        <Button size="sm" variant="secondary" onClick={() => setShowSame((v) => !v)} aria-pressed={showSame} data-testid="toggle-unchanged">
          {showSame ? "Hide unchanged statements" : "Show unchanged statements"}
        </Button>
      </div>
      <div className="hidden gap-3 text-xs font-semibold uppercase tracking-wide text-muted md:grid md:grid-cols-2" aria-hidden="true">
        <span>Original: {oldLabel}</span>
        <span>Revised: {newLabel}</span>
      </div>
      {rows.length === 0 ? <p className="text-sm text-muted">No statement differs.</p> : <ul className="rounded-lg border border-border bg-surface px-3" aria-label="Statement differences">{rows.map((u, i) => <Row key={i} u={u} />)}</ul>}
      {tables.length > 0 ? (
        <>
          <h3 className="text-base font-semibold">Tables</h3>
          <ul className="space-y-2" aria-label="Table differences">{tables.map((t, i) => <Table key={i} t={t} />)}</ul>
        </>
      ) : null}
    </section>
  );
}

/** The differences between two models, by area, each with what differs. Used for versions and for a proposed change. */
export function SpecChangeList({ changes, testId, limit = 80 }: { changes: SpecChange[]; testId: string; limit?: number }) {
  if (changes.length === 0) return <p className="text-sm text-muted">No difference.</p>;
  return (
    <ul className="space-y-1 text-sm" data-testid={testId}>
      {changes.slice(0, limit).map((c, i) => (
        <li key={`${c.area}-${c.id}-${i}`} data-area={c.area} data-op={c.op}>
          <Badge tone={c.op === "added" ? "success" : c.op === "removed" ? "danger" : "info"}>{c.op}</Badge> <span className="text-muted">{c.area}</span> <UntrustedText value={c.label} />
          {c.details.length > 0 ? <span className="text-xs text-muted"> ({c.details.join("; ")})</span> : null}
        </li>
      ))}
      {changes.length > limit ? <li className="text-xs text-muted">and {changes.length - limit} more</li> : null}
    </ul>
  );
}
